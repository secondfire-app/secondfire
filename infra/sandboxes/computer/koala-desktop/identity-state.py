"""Refresh generated labels and paths in the mounted home."""

import json
import os
from pathlib import Path
import re
import sys
import tempfile


def read(path):
    if path.is_symlink() or not path.is_file():
        return None
    return path.read_text(encoding="utf-8")


def replace(path, text):
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            stream.write(text)
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def rename_home(home):
    config = Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config")
    config.mkdir(parents=True, exist_ok=True)
    marker = config / "koala-desktop-home"
    new = str(home)
    previous = read(marker) or "/home/rakazo"
    if previous == new:
        return
    old = re.escape(previous)
    for path, pattern in (
        (config / "user-dirs.dirs", rf'^(XDG_[A-Z]+_DIR="){old}(?=[/"])'),
        (config / "gtk-3.0/bookmarks", rf'^(file://){old}(?=[/ \n]|$)'),
    ):
        existing = read(path)
        if existing is None:
            continue
        migrated = re.sub(pattern, lambda match: match[1] + new, existing, flags=re.MULTILINE)
        if migrated != existing:
            replace(path, migrated)
    replace(marker, new)


def read_json(path):
    try:
        return json.loads(read(path) or "{}")
    except (ValueError, FileNotFoundError):
        return {}


def rename_profile(directory, name):
    marker = directory / ".koala-desktop-profile-name"
    previous = {"rakazo", (read(marker) or "rakazo").casefold()}
    state_path = directory / "Local State"
    state = read_json(state_path)
    profiles = state.get("profile", {}).get("info_cache", {})
    changed = False
    for folder, info in profiles.items():
        if Path(folder).name != folder or folder in ("", ".", ".."):
            continue
        if str(info.get("name", "")).casefold() in previous and info["name"] != name:
            info.update(name=name, is_using_default_name=False)
            changed = True
        preferences_path = directory / folder / "Preferences"
        preferences = read_json(preferences_path)
        profile = preferences.get("profile", {})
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
