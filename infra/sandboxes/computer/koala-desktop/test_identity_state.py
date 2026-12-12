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
            preferences.write_text(json.dumps({
                "profile": {"name": "Rakazo", "avatar_index": 3},
                "selectfile": {"last_directory": "/home/rakazo/Work"},
                "savefile": {"default_directory": "/home/rakazo/Work"},
                "download": {"default_directory": "/home/rakazoo/Work"},
            }))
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
                subprocess.run([sys.executable, "-I", SCRIPT, "profile", profile, name.capitalize(), home], check=True)

                self.assertEqual((home / note.name).read_text(), "Saved work")
                self.assertEqual((profile / "Default" / cookies.name).read_bytes(), b"session fixture")
                labels = json.loads((profile / state.name).read_text())["profile"]["info_cache"]
                self.assertEqual(labels["Default"]["name"], name.capitalize())
                self.assertEqual(labels["Profile 1"]["name"], "Personal")
                settings = json.loads((profile / "Default" / preferences.name).read_text())
                self.assertEqual(settings["profile"]["name"], name.capitalize())
                self.assertEqual(settings["profile"]["avatar_index"], 3)
                self.assertEqual(settings["selectfile"]["last_directory"], f"{home}/Work")
                self.assertEqual(settings["savefile"]["default_directory"], f"{home}/Work")
                self.assertEqual(settings["download"]["default_directory"], "/home/rakazoo/Work")
                self.assertEqual(
                    (home / ".config/gtk-3.0/bookmarks").read_text(),
                    f"file://{home}/Work My work\nfile:///home/rakazoo/Work\n",
                )
                self.assertEqual(
                    (home / ".config" / xdg.name).read_text(),
                    'XDG_DOWNLOAD_DIR="$HOME/Download"\nXDG_DOCUMENTS_DIR="$HOME/Work"\nXDG_DESKTOP_DIR="$HOME/Scrivania"\n',
                )

    def test_absolute_worktree_and_venv_paths_survive_two_renames(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary).resolve()
            home = root / "rakazo"
            mount = root / ".workspace"
            home.mkdir()
            for name in ("rakazo", "agente", "provanome"):
                new_home = root / name
                if home != new_home:
                    home.rename(new_home)
                mount.unlink(missing_ok=True)
                home = new_home
                mount.symlink_to(home.name, target_is_directory=True)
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
                identity.install_aliases(root, identity.home_names(home))
                self.assertTrue((root / name).samefile(home))
                project = home / f"{name}-project"
                self.assertIn(f"#!{root / name}/", (project / "venv-command").read_text())
                git("-C", project, "status", "--short")
                output = subprocess.check_output([project / "venv-command"], text=True)
                self.assertEqual(output, "venv ready\n")
            self.assertEqual((root / ".hidden").read_text(), "agente\nrakazo\n")

    def test_retry_repairs_config_paths_and_records_the_alias(self):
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
            self.assertEqual(identity.home_names(home), {"agente", "provanome"})
            self.assertEqual(bookmarks.read_bytes(), f"file://{home}/Work Work".encode() + b"\xff\n")
            self.assertEqual(xdg.read_text(), 'XDG_DOWNLOAD_DIR="$HOME/Work"\nXDG_DESKTOP_DIR="$HOME/Scrivania"\n')
            self.assertEqual(xdg.stat().st_mode & 0o777, 0o644)

    def test_fresh_home_gets_no_legacy_alias(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            home = root / "agente"
            home.mkdir()
            (root / ".workspace").symlink_to(home.name, target_is_directory=True)
            identity.rename_home(home)
            (home / "saved.txt").touch()
            identity.rename_home(home)
            identity.install_aliases(root, identity.home_names(home))
            self.assertEqual(set(root.iterdir()), {home, root / ".workspace"})

    def test_initial_profile_uses_the_desktop_name(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary)
            profile = home / "chromium"
            profile.mkdir()
            identity.rename_profile(profile, "Agente", home)
            state = json.loads((profile / "Local State").read_text())
            self.assertEqual(state["profile"]["info_cache"]["Default"]["name"], "Agente")

    def test_malformed_profile_is_left_intact(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            state = directory / "Local State"
            state.write_text('{"profile":"invalid"}')
            identity.rename_profile(directory, "Agente", directory)
            self.assertEqual(state.read_text(), '{"profile":"invalid"}')

    def test_migrates_with_unwritable_home_parent(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            home = root / "agente"
            desktop = home / "Desktop"
            desktop.mkdir(parents=True)
            (desktop / "note.txt").write_text("Saved work")
            root.chmod(0o555)
            try:
                identity.rename_home(home)
            finally:
                root.chmod(0o700)
            self.assertEqual(list(root.iterdir()), [home])
            self.assertEqual((home / "Scrivania/note.txt").read_text(), "Saved work")
            self.assertEqual((desktop / "note.txt").read_text(), "Saved work")
            self.assertEqual((home / ".hidden").read_text(), "Desktop\n")
            self.assertIn('XDG_DESKTOP_DIR="$HOME/Scrivania"', (home / ".config/user-dirs.dirs").read_text())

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

    def test_launch_path_maps_local_paths_and_preserves_url_escapes(self):
        source = SCRIPT.with_name("launch-paths.sh").read_text()
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary)
            (home / ".config").mkdir()
            (home / ".config/koala-desktop-home-names").write_text("provanome\n")
            for value, expected in (
                ("file:///home/rakazo/Un%20file.html#parte", f"file://{home}/Un%20file.html#parte"),
                ("file:///home/.workspace#parte", f"file://{home}#parte"),
                ("/home/provanome/Work\n", f"{home}/Work\n"),
                ("/home/rakazo?altro", "/home/rakazo?altro"),
                ("https://example.test/home/rakazo/Work", "https://example.test/home/rakazo/Work"),
            ):
                with self.subTest(value=value):
                    output = subprocess.check_output(
                        ["/bin/sh", "-ec", source + '\nkoala_launch_path "$1"; printf "%s" "$koala_path"', "launch-path", value],
                        env={**os.environ, "HOME": str(home)}, text=True,
                    )
                    self.assertEqual(output, expected)


if __name__ == "__main__":
    unittest.main()
