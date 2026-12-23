"""Refresh generated labels and paths in the mounted home."""

import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile


def read(path):
    if path.is_symlink() or not path.is_file():
        return None
    return path.read_text(encoding="utf-8", errors="surrogateescape")


def replace(path, text):
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", errors="surrogateescape") as stream:
            if path.exists() and not path.is_symlink():
                os.fchmod(stream.fileno(), stat.S_IMODE(path.stat().st_mode))
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


# compat-shim(after v0.40.0): homes and browser profiles from before the rename keep their files
# under the former name. Reads take both. Writes update the files already there and add no copy,
# so the previous image still finds its own.
def state_files(directory, name):
    return [directory / name.format("secondfire"), directory / name.format("koala")]


def state_targets(directory, name):
    files = state_files(directory, name)
    return [path for path in files if os.path.lexists(path)] or files[:1]


HOME_MARKER = "{}-desktop-home"
HOME_HISTORY = "{}-desktop-home-names"
PROFILE_MARKER = ".{}-desktop-profile-name"


def home_names(home):
    state = home / ".config"
    config = Path(os.environ.get("XDG_CONFIG_HOME") or state)

    def saved_names():
        return "\n".join(filter(None, map(read, state_files(state, HOME_HISTORY)))) or None

    markers = [read(path) for folder in (state, config) for path in state_files(folder, HOME_MARKER)]
    previous = "\n".join(filter(None, markers)) or None
    saved = saved_names()
    if previous is None and saved is None:
        # Older images leave no identity record. Recognize populated volumes before
        # startup seeds package directories or desktop configuration in a fresh home.
        populated = any(
            entry.name not in {".bash_logout", ".bashrc", ".profile", ".config"}
            for entry in home.iterdir()
        ) or (state.is_dir() and any(
            not entry.name.startswith((".secondfire-desktop-home-names-", ".koala-desktop-home-names-")) for entry in state.iterdir()
        ))
        saved = saved_names()
        if populated and saved is None:
            previous = "/home/rakazo"
    return {
        name for name in [
            *(line.strip().removeprefix("/home/") for line in (previous or "").splitlines()),
            *(saved or "").splitlines(),
        ]
        if re.fullmatch(r"[a-z][a-z0-9-]{0,31}", name)
    } | {home.name}


def home_pattern(home, names):
    roots = "|".join(re.escape(root) for root in sorted({"/home", str(home.parent)}))
    folders = "|".join(re.escape(name) for name in sorted(names | {".workspace"}))
    return rf"(?:{roots})/(?:{folders})"


def install_aliases(root, names):
    workspace = root / ".workspace"
    current = workspace.readlink().name
    aliases = set()
    for name in names:
        if name in {current, "root"} or not re.fullmatch(r"[a-z][a-z0-9-]{0,31}", name):
            continue
        alias = root / name
        try:
            alias.symlink_to(workspace.name, target_is_directory=True)
        except FileExistsError:
            if not alias.is_symlink() or alias.readlink() != Path(workspace.name):
                continue
        aliases.add(name)
    if aliases:
        hidden = root / ".hidden"
        contents = read(hidden) or ""
        names = set(contents.splitlines()) | aliases
        updated = "\n".join(sorted(names)) + "\n"
        if updated != contents:
            replace(hidden, updated)
            hidden.chmod(0o644)


def rename_home(home):
    state = home / ".config"
    names = home_names(home)
    state.mkdir(parents=True, exist_ok=True)
    config = Path(os.environ.get("XDG_CONFIG_HOME") or state)
    target = f"/home/{home.name}" if home.parent == Path("/home") else str(home)

    saved_names = "\n".join(sorted(names)) + "\n"
    for history in state_targets(state, HOME_HISTORY):
        if read(history) != saved_names:
            replace(history, saved_names)

    old = home_pattern(home, names | {"rakazo"})
    config.mkdir(parents=True, exist_ok=True)
    for path, pattern, replacement in (
        (config / "user-dirs.dirs", rf'^(XDG_[A-Z_]+_DIR="){old}(?=[/"])', "$HOME"),
        (config / "gtk-3.0/bookmarks", rf'^(file://){old}(?=[/ \n]|$)', target),
    ):
        existing = read(path)
        if existing is None:
            continue
        migrated = re.sub(pattern, lambda match: match[1] + replacement, existing, flags=re.MULTILINE)
        if path.name == "user-dirs.dirs":
            migrated = localize_desktop_directory(home, migrated)
        if migrated != existing:
            replace(path, migrated)
    if not (config / "user-dirs.dirs").exists() and not (config / "user-dirs.dirs").is_symlink():
        replace(config / "user-dirs.dirs", localize_desktop_directory(home, ""))
    localize_thunar_action(config / "Thunar/uca.xml")
    for marker in state_targets(state, HOME_MARKER):
        if read(marker) != f"/home/{home.name}":
            replace(marker, f"/home/{home.name}")


def localize_desktop_directory(home, config):
    default = 'XDG_DESKTOP_DIR="$HOME/Desktop"'
    localized = 'XDG_DESKTOP_DIR="$HOME/Scrivania"'
    if not re.search(r"^XDG_DESKTOP_DIR=", config, re.MULTILINE):
        config = config.rstrip("\n") + ("\n" if config else "") + default + "\n"
    if default not in config.splitlines():
        return config
    desktop, scrivania = home / "Desktop", home / "Scrivania"
    if desktop.is_dir() and not desktop.is_symlink() and not (scrivania.exists() or scrivania.is_symlink()):
        desktop.rename(scrivania)
    if not desktop.exists() and not desktop.is_symlink() and scrivania.is_dir():
        desktop.symlink_to(scrivania.name, target_is_directory=True)
    if desktop.is_symlink() and desktop.readlink() == Path(scrivania.name):
        hidden = home / ".hidden"
        if not hidden.is_symlink():
            contents = read(hidden) or ""
            if "Desktop" not in contents.splitlines():
                replace(hidden, contents.rstrip("\n") + ("\n" if contents else "") + "Desktop\n")
        return config.replace(default, localized)
    if desktop.exists() or desktop.is_symlink():
        return config
    if scrivania.exists() and not scrivania.is_dir():
        return config
    scrivania.mkdir(exist_ok=True)
    return config.replace(default, localized)


def localize_thunar_action(path):
    existing = read(path)
    if existing is None:
        return

    def translate(match):
        action = match[0]
        if "<command>exo-open --working-directory %f --launch TerminalEmulator</command>" not in action:
            return action
        return action.replace("<name>Open Terminal Here</name>", "<name>Apri il terminale qui</name>").replace(
            "<description>Example for a custom action</description>",
            "<description>Apre il terminale in questa cartella</description>",
        )

    migrated = re.sub(r"<action>.*?</action>", translate, existing, flags=re.DOTALL)
    if migrated != existing:
        replace(path, migrated)


def read_json(path):
    try:
        return as_object(json.loads(read(path) or "{}"))
    except (ValueError, FileNotFoundError):
        return {}


def as_object(value):
    return value if isinstance(value, dict) else {}


def rename_profile(directory, name, home):
    markers = state_files(directory, PROFILE_MARKER)
    previous = {"rakazo", *((read(marker) or "rakazo").casefold() for marker in markers)}
    state_path = directory / "Local State"
    default_preferences = directory / "Default/Preferences"
    if not os.path.lexists(state_path) and not os.path.lexists(default_preferences.parent):
        default_preferences.parent.mkdir()
        replace(default_preferences, json.dumps({"profile": {"name": name, "using_default_name": False}}))
        replace(state_path, json.dumps({"profile": {"info_cache": {
            "Default": {"name": name, "is_using_default_name": False},
        }}}))
    state = read_json(state_path)
    profiles = as_object(as_object(state.get("profile")).get("info_cache"))
    changed = False
    old = re.compile(home_pattern(home, home_names(home) | {"rakazo"}) + r"(?=/|$)")
    for folder, info in profiles.items():
        if Path(folder).name != folder or folder in ("", ".", "..") or (directory / folder).is_symlink():
            continue
        info = as_object(info)
        if str(info.get("name", "")).casefold() in previous and info["name"] != name:
            info.update(name=name, is_using_default_name=False)
            changed = True
        preferences_path = directory / folder / "Preferences"
        preferences = read_json(preferences_path)
        profile = as_object(preferences.get("profile"))
        preferences_changed = False
        if str(profile.get("name", "")).casefold() in previous and profile["name"] != name:
            profile.update(name=name, using_default_name=False)
            preferences_changed = True
        for section, key in (
            ("selectfile", "last_directory"),
            ("savefile", "default_directory"),
            ("download", "default_directory"),
        ):
            settings = as_object(preferences.get(section))
            value = settings.get(key)
            if isinstance(value, str) and old.match(value):
                mapped = old.sub(lambda _: str(home), value, count=1)
                if mapped != value:
                    settings[key] = mapped
                    preferences_changed = True
        if preferences_changed:
            replace(preferences_path, json.dumps(preferences))
    if changed:
        replace(state_path, json.dumps(state))
    for marker in state_targets(directory, PROFILE_MARKER):
        if read(marker) != name:
            replace(marker, name)


if __name__ == "__main__":
    operation, path, *args = sys.argv[1:]
    if operation == "home":
        rename_home(Path(path))
    elif operation == "aliases":
        home = Path(path)
        print("\n".join(sorted(home_names(home) - {home.name})))
    elif operation == "install-aliases":
        install_aliases(Path(path), args)
    elif operation == "profile":
        name, home = args
        rename_profile(Path(path), name, Path(home))
    elif operation == "thunar":
        localize_thunar_action(Path(path))
