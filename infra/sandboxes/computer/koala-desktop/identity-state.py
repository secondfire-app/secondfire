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


def rename_home(home):
    state = home / ".config"
    state.mkdir(parents=True, exist_ok=True)
    config = Path(os.environ.get("XDG_CONFIG_HOME") or state)
    marker = state / "koala-desktop-home"
    history = state / "koala-desktop-home-names"
    previous = (read(marker) or read(config / marker.name) or "/home/rakazo").removeprefix("/home/")
    names = {
        name for name in [previous, *(read(history) or "").splitlines()]
        if re.fullmatch(r"[a-z][a-z0-9-]{0,31}", name)
    } | {"rakazo", home.name}
    for name in sorted(names - {home.name}):
        alias = home.with_name(name)
        try:
            alias.symlink_to(home.name, target_is_directory=True)
        except FileExistsError:
            if not alias.is_symlink() or not alias.exists() or not alias.samefile(home):
                print(f"Could not restore former home address {alias}", file=sys.stderr)

    saved_names = "\n".join(sorted(names)) + "\n"
    if read(history) != saved_names:
        replace(history, saved_names)

    old = r"/home/(?:" + "|".join(re.escape(name) for name in sorted(names)) + ")"
    for path, pattern, replacement in (
        (config / "user-dirs.dirs", rf'^(XDG_[A-Z_]+_DIR="){old}(?=[/"])', "$HOME"),
        (config / "gtk-3.0/bookmarks", rf'^(file://){old}(?=[/ \n]|$)', "/home/rakazo"),
    ):
        existing = read(path)
        if existing is None:
            continue
        migrated = re.sub(pattern, lambda match: match[1] + replacement, existing, flags=re.MULTILINE)
        if migrated != existing:
            replace(path, migrated)
    localize_thunar_action(config / "Thunar/uca.xml")
    if read(marker) != f"/home/{home.name}":
        replace(marker, f"/home/{home.name}")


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


def rename_profile(directory, name):
    marker = directory / ".koala-desktop-profile-name"
    previous = {"rakazo", (read(marker) or "rakazo").casefold()}
    state_path = directory / "Local State"
    state = read_json(state_path)
    profiles = as_object(as_object(state.get("profile")).get("info_cache"))
    changed = False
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
        if str(profile.get("name", "")).casefold() in previous and profile["name"] != name:
            profile.update(name=name, using_default_name=False)
            replace(preferences_path, json.dumps(preferences))
    if changed:
        replace(state_path, json.dumps(state))
    if read(marker) != name:
        replace(marker, name)


if __name__ == "__main__":
    operation, path, *args = sys.argv[1:]
    if operation == "home":
        rename_home(Path(path))
    elif operation == "profile":
        rename_profile(Path(path), *args)
    elif operation == "thunar":
        localize_thunar_action(Path(path))
