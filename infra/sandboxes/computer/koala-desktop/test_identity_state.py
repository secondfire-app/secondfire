import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).with_name("identity-state.py")
SPEC = importlib.util.spec_from_file_location("identity_state", SCRIPT)
identity = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(identity)


def git(*args):
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
    subprocess.run(["git", *args], env=env, check=True, stdout=subprocess.DEVNULL)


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
            for name in ("rakazo", "agente", "provanome"):
                new_home = home.with_name(name)
                if home != new_home:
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
                self.assertEqual(
                    (home / ".config/gtk-3.0/bookmarks").read_text(),
                    "file:///home/rakazo/Work My work\nfile:///home/rakazoo/Work\n",
                )
                self.assertEqual(
                    (home / ".config" / xdg.name).read_text(),
                    'XDG_DOWNLOAD_DIR="$HOME/Download"\nXDG_DOCUMENTS_DIR="$HOME/Work"\n',
                )

    def test_absolute_worktree_and_venv_paths_survive_two_renames(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary).resolve()
            home = root / "rakazo"
            home.mkdir()
            for name in ("rakazo", "agente", "provanome"):
                new_home = root / name
                if home != new_home:
                    home.rename(new_home)
                    for alias in root.iterdir():
                        if alias.is_symlink():
                            alias.unlink()
                home = new_home
                identity.rename_home(home)
                if name != "provanome":
                    repo = home / f"{name}-repo"
                    project = home / f"{name}-project"
                    git("init", "--quiet", repo)
                    git("-C", repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
                        "commit", "--quiet", "--allow-empty", "-m", "fixture")
                    git("-C", repo, "worktree", "add", "--quiet", "--detach", project)
                    subprocess.run([sys.executable, "-m", "venv", "--without-pip", project / ".venv"], check=True)
                    command = project / "venv-command"
                    command.write_text(f"#!{project}/.venv/bin/python\nprint('venv ready')\n")
                    command.chmod(0o755)
            for name in ("rakazo", "agente"):
                self.assertEqual((root / name).resolve(), home)
                project = home / f"{name}-project"
                git("-C", project, "status", "--short")
                output = subprocess.check_output([project / "venv-command"], text=True)
                self.assertEqual(output, "venv ready\n")

    def test_retry_repairs_v4_paths_and_keeps_rollback_paths(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary) / "provanome"
            config = home / ".config"
            bookmarks = config / "gtk-3.0/bookmarks"
            bookmarks.parent.mkdir(parents=True)
            bookmarks.write_bytes(b"file:///home/agente/Work Work\xff\n")
            xdg = config / "user-dirs.dirs"
            xdg.write_text('XDG_DOWNLOAD_DIR="/home/agente/Work"\n')
            xdg.chmod(0o644)
            marker = config / "koala-desktop-home"
            marker.write_text("/home/agente")
            replace = identity.replace

            def interrupted(path, content):
                if path == bookmarks:
                    raise OSError("interrupted")
                replace(path, content)

            with patch.object(identity, "replace", interrupted), self.assertRaises(OSError):
                identity.rename_home(home)
            self.assertEqual(marker.read_text(), "/home/agente")
            identity.rename_home(home)
            self.assertEqual(marker.read_text(), "/home/provanome")
            self.assertTrue((home.parent / "agente").samefile(home))
            self.assertEqual(bookmarks.read_bytes(), b"file:///home/rakazo/Work Work\xff\n")
            self.assertEqual(xdg.read_text(), 'XDG_DOWNLOAD_DIR="$HOME/Work"\n')
            self.assertEqual(xdg.stat().st_mode & 0o777, 0o644)

    def test_malformed_profile_is_left_intact(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            state = directory / "Local State"
            state.write_text('{"profile":"invalid"}')
            identity.rename_profile(directory, "Agente")
            self.assertEqual(state.read_text(), '{"profile":"invalid"}')

    def test_localizes_only_the_default_thunar_terminal_action(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "uca.xml"
            action = "<action><name>Open Terminal Here</name><command>{}</command></action>"
            custom = action.format("custom-terminal")
            default = action.format("exo-open --working-directory %f --launch TerminalEmulator")
            path.write_text(f"<actions>{custom}{default}</actions>")
            identity.localize_thunar_action(path)
            self.assertEqual(path.read_text(), f"<actions>{custom}{default.replace('Open Terminal Here', 'Apri il terminale qui')}</actions>")

    def test_reserved_and_invalid_names_are_refused_before_modifying_accounts(self):
        for name in ("", "Agente", "../x", "a b", "rakazo", "root", "a" * 33):
            with self.subTest(name=name):
                result = subprocess.run(
                    ["/bin/sh", SCRIPT.with_name("install-identity"), name],
                    capture_output=True, text=True,
                )
                self.assertEqual(result.returncode, 1)
                self.assertIn("KOALA_AGENT_USER", result.stderr)

    def test_graphical_session_takes_the_configured_home(self):
        source = SCRIPT.with_name("session-home.sh").read_text()
        with tempfile.TemporaryDirectory() as temporary:
            identity_config = Path(temporary) / "identity.conf"
            identity_config.write_text("KOALA_AGENT_USER=provanome\nKOALA_AGENT_DISPLAY_NAME=Provanome\n")
            source = source.replace("/opt/koala-desktop/identity.conf", '"$1"')
            for legacy, expected in (("/home/rakazo/", "/home/provanome"), ("/srv/custom", "/srv/custom")):
                with self.subTest(home=legacy):
                    output = subprocess.check_output(
                        ["/bin/sh", "-ec", source + '\nprintf "%s" "$HOME"', "session-home", identity_config],
                        env={**os.environ, "HOME": legacy}, text=True,
                    )
                    self.assertEqual(output, expected)


if __name__ == "__main__":
    unittest.main()
