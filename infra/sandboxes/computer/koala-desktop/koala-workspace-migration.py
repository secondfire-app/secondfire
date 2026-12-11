"""Move generated Git and Python workspace references to the stable mount."""

import os
from pathlib import Path
import re
import sys


def migrate_workspace(home, names, read, replace):
    root = home.parent
    workspace = str(root / ".workspace")
    old_root = re.escape(str(root)) + r"/(?:" + "|".join(map(re.escape, sorted(names))) + r")(?=/|$)"
    old_path = re.compile(old_root)
    failed = False

    def update(path, pattern):
        nonlocal failed
        try:
            existing = read(path)
            if existing is None:
                return
            migrated = re.sub(
                pattern,
                lambda match: old_path.sub(lambda _: workspace, match[0], count=1),
                existing,
                flags=re.MULTILINE,
            )
            if migrated != existing:
                replace(path, migrated)
        except OSError as error:
            failed = True
            print(f"Potrebbe essere necessario ripristinare il percorso di {path}: {error.strerror}", file=sys.stderr)

    def visit(directory):
        for folder, dirs, files in os.walk(directory, followlinks=False):
            folder = Path(folder)
            dirs[:] = [name for name in dirs if not name.startswith(".") or name in (".git", ".venv")]
            if ".git" in files:
                update(folder / ".git", rf"^gitdir: {old_root}")
            git = folder / ".git"
            if ".git" in dirs:
                dirs.remove(".git")
                worktrees = git / "worktrees"
                if not git.is_symlink() and not worktrees.is_symlink():
                    for entry in worktrees.glob("*"):
                        if not entry.is_symlink():
                            update(entry / "gitdir", rf"^{old_root}")
            if "pyvenv.cfg" in files and "bin" in dirs:
                dirs.remove("bin")
                bin_dir = folder / "bin"
                if bin_dir.is_symlink():
                    continue
                for entry in bin_dir.iterdir():
                    if not entry.is_symlink() and entry.is_file() and entry.stat().st_size <= 64 * 1024:
                        update(entry, rf"""^(?:\#!|\s*(?:export )?VIRTUAL_ENV=["']?){old_root}""")
            if ".venv" in dirs and (folder / ".venv/pyvenv.cfg").is_file():
                for name in files:
                    entry = folder / name
                    if not entry.is_symlink() and entry.is_file() and os.access(entry, os.X_OK) and entry.stat().st_size <= 64 * 1024:
                        update(entry, rf"^\#!{old_root}(?=/[^\n]+/\.venv/bin/)")

    visit(home)
    tools = home / ".local/share/uv/tools"
    if tools.resolve().is_relative_to(home.resolve()):
        visit(tools)
    return not failed
