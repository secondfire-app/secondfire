import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("identity-state.py")


class IdentityStateTest(unittest.TestCase):
    def test_two_renames_keep_workspace_and_profile_contents(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary) / "rakazo"
            config = home / ".config"
            bookmarks = config / "gtk-3.0/bookmarks"
            bookmarks.parent.mkdir(parents=True)
            bookmarks.write_text("file:///home/rakazo/Work My work\nfile:///home/rakazoo/Work\n")
            xdg = config / "user-dirs.dirs"
            xdg.write_text('XDG_DOWNLOAD_DIR="/home/rakazo/Download"\nXDG_DOCUMENTS_DIR="$HOME/Work"\n')
            note = home / "note.txt"
            note.write_text("Saved work")
            profile = home / ".browser-profiles/chromium"
            preferences = profile / "Default/Preferences"
            preferences.parent.mkdir(parents=True)
            preferences.write_text(json.dumps({"profile": {"name": "Rakazo", "avatar_index": 3}}))
            cookies = preferences.parent / "Cookies"
            cookies.write_bytes(b"session fixture")
            state = profile / "Local State"
            state.write_text(json.dumps({"profile": {"info_cache": {
                "Default": {"name": "Rakazo"},
                "Profile 1": {"name": "Personal"},
            }}}))
            for name in ("agente", "provanome"):
                new_home = home.with_name(name)
                home.rename(new_home)
                home = new_home
                subprocess.run([sys.executable, "-I", SCRIPT, "home", home], check=True)
                profile = home / ".browser-profiles/chromium"
                subprocess.run([sys.executable, "-I", SCRIPT, "profile", profile, name.capitalize()], check=True)

                self.assertEqual((home / note.name).read_text(), "Saved work")
                self.assertEqual((profile / "Default" / cookies.name).read_bytes(), b"session fixture")
                labels = json.loads((profile / state.name).read_text())["profile"]["info_cache"]
                self.assertEqual(labels["Default"]["name"], name.capitalize())
                self.assertEqual(labels["Profile 1"]["name"], "Personal")
                settings = json.loads((profile / "Default" / preferences.name).read_text())["profile"]
                self.assertEqual(settings["name"], name.capitalize())
                self.assertEqual(settings["avatar_index"], 3)
                expected_home = str(home)
                self.assertEqual(
                    (home / ".config/gtk-3.0/bookmarks").read_text(),
                    f"file://{expected_home}/Work My work\nfile:///home/rakazoo/Work\n",
                )
                self.assertEqual(
                    (home / ".config" / xdg.name).read_text(),
                    f'XDG_DOWNLOAD_DIR="{expected_home}/Download"\nXDG_DOCUMENTS_DIR="$HOME/Work"\n',
                )
