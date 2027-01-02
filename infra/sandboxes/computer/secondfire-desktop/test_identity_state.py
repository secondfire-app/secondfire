import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET


SCRIPT = Path(__file__).with_name("identity-state.py")
SPEC = importlib.util.spec_from_file_location("identity_state", SCRIPT)
identity = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(identity)

THEME_SCRIPT = Path(__file__).with_name("desktop-theme.py")
THEME_SPEC = importlib.util.spec_from_file_location("desktop_theme", THEME_SCRIPT)
desktop_theme = importlib.util.module_from_spec(THEME_SPEC)
THEME_SPEC.loader.exec_module(desktop_theme)
ICON_SCRIPT = Path(__file__).parent / "icons/install.py"
ICON_SPEC = importlib.util.spec_from_file_location("desktop_icons", ICON_SCRIPT)
desktop_icons = importlib.util.module_from_spec(ICON_SPEC)
ICON_SPEC.loader.exec_module(desktop_icons)
XFCONF_DEFAULTS = Path(__file__).parent / "xfce/xfce4/xfconf/xfce-perchannel-xml"


def git(*args):
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
    subprocess.run(["git", *args], env=env, check=True, stdout=subprocess.DEVNULL)


class IdentityStateTest(unittest.TestCase):
    def setUp(self):
        # Each synthetic home owns its settings, even when the runner sets a shared directory.
        config = os.environ.pop("XDG_CONFIG_HOME", None)
        if config is not None:
            self.addCleanup(os.environ.__setitem__, "XDG_CONFIG_HOME", config)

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
            marker = config / "secondfire-desktop-home"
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

    def test_home_from_before_the_rename_keeps_its_files_and_gets_no_copy(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary) / "provanome"
            config = home / ".config"
            config.mkdir(parents=True)
            (config / "koala-desktop-home").write_text("/home/agente")
            (config / "koala-desktop-home-names").write_text("agente\nprimo\n")
            identity.rename_home(home)
            self.assertEqual(identity.home_names(home), {"agente", "primo", "provanome"})
            self.assertEqual((config / "koala-desktop-home").read_text(), "/home/provanome")
            self.assertEqual((config / "koala-desktop-home-names").read_text(), "agente\nprimo\nprovanome\n")
            self.assertEqual(list(config.glob("*secondfire*")), [])

            # A rollback can leave a file under each name: both count and stay equal.
            (config / "secondfire-desktop-home-names").write_text("secondo\n")
            identity.rename_home(home)
            names = "agente\nprimo\nprovanome\nsecondo\n"
            for prefix in ("koala", "secondfire"):
                self.assertEqual((config / f"{prefix}-desktop-home-names").read_text(), names)

    def test_browser_profile_from_before_the_rename_keeps_its_marker(self):
        with tempfile.TemporaryDirectory() as temporary:
            profile = Path(temporary)
            (profile / ".koala-desktop-profile-name").write_text("Agente")
            (profile / "Local State").write_text(json.dumps({"profile": {"info_cache": {"Default": {"name": "Agente"}}}}))
            identity.rename_profile(profile, "Provanome", profile)
            state = json.loads((profile / "Local State").read_text())
            self.assertEqual(state["profile"]["info_cache"]["Default"]["name"], "Provanome")
            self.assertEqual((profile / ".koala-desktop-profile-name").read_text(), "Provanome")
            self.assertFalse((profile / ".secondfire-desktop-profile-name").exists())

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
                self.assertIn("SECONDFIRE_AGENT_USER", result.stderr)

    def test_graphical_session_takes_the_configured_home(self):
        source = SCRIPT.with_name("session-home.sh").read_text()
        with tempfile.TemporaryDirectory() as temporary:
            identity_config = Path(temporary) / "identity.conf"
            identity_config.write_text("KOALA_AGENT_USER=provanome\nKOALA_AGENT_DISPLAY_NAME=Provanome\n")
            source = source.replace("/opt/secondfire-desktop/identity.conf", '"$1"')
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
            (home / ".config/secondfire-desktop-home-names").write_text("provanome\n")
            (home / ".config/koala-desktop-home-names").write_text("primo\n")
            for value, expected in (
                ("file:///home/rakazo/Un%20file.html#parte", f"file://{home}/Un%20file.html#parte"),
                ("file:///home/.workspace#parte", f"file://{home}#parte"),
                ("/home/provanome/Work\n", f"{home}/Work\n"),
                ("/home/primo/Work", f"{home}/Work"),
                ("/home/estraneo/Work", "/home/estraneo/Work"),
                ("/home/rakazo?altro", "/home/rakazo?altro"),
                ("https://example.test/home/rakazo/Work", "https://example.test/home/rakazo/Work"),
            ):
                with self.subTest(value=value):
                    output = subprocess.check_output(
                        ["/bin/sh", "-ec", source + '\nsecondfire_launch_path "$1"; printf "%s" "$secondfire_path"', "launch-path", value],
                        env={**os.environ, "HOME": str(home)}, text=True,
                    )
                    self.assertEqual(output, expected)


class DesktopThemeTest(unittest.TestCase):
    def read_prop(self, xml_path, *names):
        root = ET.parse(xml_path).getroot()
        node = desktop_theme.find_property(root, *names)
        return None if node is None else node.get("value")

    def test_fresh_profile_receives_graphite_dark_defaults(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary) / "agente"
            home.mkdir()
            session = Path(temporary) / "session"
            desktop_theme.prepare_session_xfconf(home, XFCONF_DEFAULTS, session)
            self.assertEqual(
                self.read_prop(session / "xfce4-desktop.xml", "backdrop", "screen0", "monitorscreen", "workspace0", "last-image"),
                "/opt/secondfire-desktop/wallpaper.png",
            )
            self.assertEqual(self.read_prop(session / "xsettings.xml", "Net", "ThemeName"), "Secondfire")
            self.assertEqual(self.read_prop(session / "xsettings.xml", "Net", "IconThemeName"), "Secondfire")
            self.assertEqual(self.read_prop(session / "xsettings.xml", "Gtk", "FontName"), "Inter 10")
            self.assertEqual(self.read_prop(session / "xsettings.xml", "Gdk", "WindowScalingFactor"), "2")
            self.assertEqual(self.read_prop(session / "xfwm4.xml", "general", "theme"), "Secondfire")
            self.assertEqual(self.read_prop(session / "xfwm4.xml", "general", "use_compositing"), "false")
            self.assertEqual(self.read_prop(session / "xfce4-panel.xml", "panels", "panel-1", "size"), "40")
            self.assertEqual(
                self.read_prop(session / "xfce4-panel.xml", "plugins", "plugin-4", "button-icon"),
                "view-app-grid",
            )

    def test_existing_profile_with_previous_defaults_upgrades_to_graphite_dark(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary) / "agente"
            user_xfconf = home / ".config/xfce4/xfconf/xfce-perchannel-xml"
            user_xfconf.mkdir(parents=True)
            (user_xfconf / "xfce4-desktop.xml").write_text(
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<channel name="xfce4-desktop" version="1.0">\n'
                '  <property name="backdrop" type="empty">\n'
                '    <property name="screen0" type="empty">\n'
                '      <property name="monitorscreen" type="empty">\n'
                '        <property name="workspace0" type="empty">\n'
                '          <property name="last-image" type="string" value="/usr/share/backgrounds/xfce/xfce-x.svg"/>\n'
                '        </property>\n'
                '      </property>\n'
                '    </property>\n'
                '  </property>\n'
                '</channel>\n'
            )
            (user_xfconf / "xsettings.xml").write_text(
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<channel name="xsettings" version="1.0">\n'
                '  <property name="Net" type="empty">\n'
                '    <property name="ThemeName" type="string" value="Koala"/>\n'
                '    <property name="IconThemeName" type="string" value="Adwaita"/>\n'
                '  </property>\n'
                '</channel>\n'
            )
            (user_xfconf / "xfwm4.xml").write_text(
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<channel name="xfwm4" version="1.0">\n'
                '  <property name="general" type="empty">\n'
                '    <property name="theme" type="string" value="Default-xhdpi"/>\n'
                '    <property name="title_font" type="string" value="DejaVu Sans Bold 10"/>\n'
                '    <property name="use_compositing" type="bool" value="true"/>\n'
                '  </property>\n'
                '</channel>\n'
            )
            (user_xfconf / "xfce4-panel.xml").write_text(
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<channel name="xfce4-panel" version="1.0">\n'
                '  <property name="panels" type="array">\n'
                '    <value type="int" value="1"/>\n'
                '    <property name="panel-1" type="empty">\n'
                '      <property name="size" type="uint" value="32"/>\n'
                '      <property name="plugin-ids" type="array">\n'
                '        <value type="int" value="5"/><value type="int" value="4"/>\n'
                '        <value type="int" value="1"/><value type="int" value="2"/>\n'
                '        <value type="int" value="6"/><value type="int" value="3"/>\n'
                '        <value type="int" value="7"/><value type="int" value="8"/>\n'
                '      </property>\n'
                '    </property>\n'
                '  </property>\n'
                '  <property name="plugins" type="empty">\n'
                '    <property name="plugin-4" type="string" value="applicationsmenu">\n'
                '      <property name="button-icon" type="string" value="org.xfce.panel.applicationsmenu"/>\n'
                '    </property>\n'
                '  </property>\n'
                '</channel>\n'
            )
            session = Path(temporary) / "session"
            desktop_theme.prepare_session_xfconf(home, XFCONF_DEFAULTS, session)

            self.assertEqual(
                self.read_prop(session / "xfce4-desktop.xml", "backdrop", "screen0", "monitorscreen", "workspace0", "last-image"),
                "/opt/secondfire-desktop/wallpaper.png",
            )
            # The previous image can still boot this home and lacks the folder these would name.
            for name in ("xfce4-desktop.xml", "xfce4-panel.xml"):
                self.assertNotIn("secondfire", (user_xfconf / name).read_text())
            self.assertEqual(self.read_prop(session / "xsettings.xml", "Net", "IconThemeName"), "Secondfire")
            self.assertEqual(self.read_prop(session / "xfwm4.xml", "general", "theme"), "Secondfire")
            self.assertEqual(self.read_prop(session / "xfwm4.xml", "general", "use_compositing"), "false")
            self.assertEqual(self.read_prop(session / "xfce4-panel.xml", "panels", "panel-1", "size"), "40")

    def test_panel_and_wallpaper_saved_before_the_rename_are_used_without_touching_the_home(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary) / "agente"
            launcher = home / ".config/xfce4/panel/launcher-1/koala-browser.desktop"
            launcher.parent.mkdir(parents=True)
            launcher.write_text("[Desktop Entry]\nName=Personalizzato\n")
            user_xfconf = home / ".config/xfce4/xfconf/xfce-perchannel-xml"
            user_xfconf.mkdir(parents=True)
            saved = (XFCONF_DEFAULTS / "xfce4-desktop.xml").read_text().replace("secondfire", "koala")
            (user_xfconf / "xfce4-desktop.xml").write_text(saved)
            session = Path(temporary) / "session"
            desktop_theme.prepare_session_xfconf(home, XFCONF_DEFAULTS, session)

            def launcher_name(plugin):
                panel = ET.parse(session / "xfce4-panel.xml").getroot()
                return desktop_theme.find_property(panel, "plugins", plugin, "items")[0].get("value")

            self.assertEqual(launcher_name("plugin-1"), "koala-browser.desktop")
            self.assertEqual(launcher_name("plugin-2"), "secondfire-terminal.desktop")
            self.assertEqual(
                self.read_prop(session / "xfce4-desktop.xml", "backdrop", "screen0", "monitorscreen", "workspace0", "last-image"),
                "/opt/secondfire-desktop/wallpaper.png",
            )
            self.assertEqual((user_xfconf / "xfce4-desktop.xml").read_text(), saved)

    def test_icon_aliases_resolve_to_the_same_drawing_in_both_sizes(self):
        with tempfile.TemporaryDirectory() as temporary:
            theme = Path(temporary)
            desktop_icons.install(theme)
            for size in ("scalable", "large"):
                icons = theme / size
                self.assertTrue((icons / "go-home-symbolic.svg").samefile(icons / "user-home.svg"))
                self.assertTrue((icons / "org.xfce.thunar.svg").samefile(icons / "folder.svg"))
                for path in icons.glob("*.svg"):
                    self.assertTrue(path.is_file(), path)
                    if not path.is_symlink():
                        self.assertGreater(len(ET.parse(path).getroot()), 0, path)

    def test_thunar_file_icons_keep_the_panel_and_symbolic_icons_unchanged(self):
        with tempfile.TemporaryDirectory() as temporary:
            theme = Path(temporary) / "desktop"
            files = Path(temporary) / "thunar"
            desktop_icons.install(theme)
            desktop_icons.install(files, thunar=True)
            for size in ("scalable", "large"):
                for name in ("go-home", "folder", "folder-documents", "text-csv", "application-pdf"):
                    regular = ET.parse(theme / size / f"{name}.svg").getroot()
                    white = ET.parse(files / size / f"{name}.svg").getroot()
                    self.assertNotEqual(regular.get("stroke"), white.get("stroke"))
                    self.assertEqual(white.get("stroke"), "#ffffff")
                    white.set("stroke", regular.get("stroke"))
                    self.assertEqual(ET.tostring(white), ET.tostring(regular))
                for name in ("folder-symbolic", "go-home-symbolic", "view-app-grid", "go-next", "edit-copy", "org.xfce.thunar"):
                    self.assertFalse((files / size / f"{name}.svg").exists())

    def test_graphite_themes_upgrade_in_session_without_breaking_rollback(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary) / "agente"
            config = home / ".config/xfce4/xfconf/xfce-perchannel-xml"
            config.mkdir(parents=True)
            (config / "xsettings.xml").write_text(
                '<channel name="xsettings"><property name="Net" type="empty">'
                '<property name="ThemeName" type="string" value="Koala"/>'
                '<property name="IconThemeName" type="string" value="Koala"/>'
                '</property></channel>'
            )
            (config / "xfwm4.xml").write_text(
                '<channel name="xfwm4"><property name="general" type="empty">'
                '<property name="theme" type="string" value="Koala"/>'
                '</property></channel>'
            )
            session = Path(temporary) / "session"
            desktop_theme.prepare_session_xfconf(home, XFCONF_DEFAULTS, session)

            for file, group, name in [
                ("xsettings.xml", "Net", "ThemeName"),
                ("xsettings.xml", "Net", "IconThemeName"),
                ("xfwm4.xml", "general", "theme"),
            ]:
                self.assertEqual(self.read_prop(session / file, group, name), "Secondfire")
                self.assertEqual(self.read_prop(config / file, group, name), "Koala")

    def test_user_customizations_are_preserved_and_malformed_xml_falls_back(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary) / "agente"
            user_xfconf = home / ".config/xfce4/xfconf/xfce-perchannel-xml"
            user_xfconf.mkdir(parents=True)
            custom_wallpaper = str(home / "Immagini/mio-sfondo.png")
            desktop_xml = (
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<channel name="xfce4-desktop" version="1.0">\n'
                '  <property name="backdrop" type="empty">\n'
                '    <property name="screen0" type="empty">\n'
                '      <property name="monitorscreen" type="empty">\n'
                '        <property name="workspace0" type="empty">\n'
                f'          <property name="last-image" type="string" value="{custom_wallpaper}"/>\n'
                '          <property name="image-style" type="int" value="4"/>\n'
                '        </property>\n'
                '      </property>\n'
                '    </property>\n'
                '  </property>\n'
                '</channel>\n'
            )
            (user_xfconf / "xfce4-desktop.xml").write_text(desktop_xml)
            (user_xfconf / "xsettings.xml").write_text(
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<channel name="xsettings" version="1.0">\n'
                '  <property name="Net" type="empty">\n'
                '    <property name="ThemeName" type="string" value="CustomTheme"/>\n'
                '    <property name="IconThemeName" type="string" value="CustomIcons"/>\n'
                '  </property>\n'
                '  <property name="Gtk" type="empty">\n'
                '    <property name="FontName" type="string" value="Cantarell 11"/>\n'
                '  </property>\n'
                '</channel>\n'
            )
            (user_xfconf / "xfce4-panel.xml").write_text("<not valid xml")
            (user_xfconf / "thunar.xml").write_text(
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<channel name="thunar" version="1.0">\n'
                '  <property name="last-view" type="string" value="ThunarDetailsView"/>\n'
                '  <property name="last-window-width" type="int" value="910"/>\n'
                '</channel>\n'
            )
            session = Path(temporary) / "session"
            desktop_theme.prepare_session_xfconf(home, XFCONF_DEFAULTS, session)

            self.assertEqual(
                self.read_prop(session / "xfce4-desktop.xml", "backdrop", "screen0", "monitorscreen", "workspace0", "last-image"),
                custom_wallpaper,
            )
            self.assertEqual((user_xfconf / "xfce4-desktop.xml").read_text(), desktop_xml)
            self.assertEqual(self.read_prop(session / "xsettings.xml", "Net", "ThemeName"), "CustomTheme")
            self.assertEqual(self.read_prop(session / "xsettings.xml", "Net", "IconThemeName"), "CustomIcons")
            self.assertEqual(self.read_prop(session / "xsettings.xml", "Gtk", "FontName"), "Cantarell 11")
            self.assertEqual(self.read_prop(session / "xsettings.xml", "Gdk", "WindowScalingFactor"), "2")
            self.assertEqual(self.read_prop(session / "xfce4-panel.xml", "panels", "panel-1", "size"), "40")
            self.assertEqual(self.read_prop(session / "thunar.xml", "last-view"), "ThunarDetailsView")
            self.assertEqual(self.read_prop(session / "thunar.xml", "last-window-width"), "910")
            self.assertEqual(
                self.read_prop(session / "thunar.xml", "last-window-height"),
                self.read_prop(XFCONF_DEFAULTS / "thunar.xml", "last-window-height"),
            )

    def test_read_only_user_xfconf_still_applies_graphite_theme_to_session(self):
        with tempfile.TemporaryDirectory() as temporary:
            home = Path(temporary) / "agente"
            user_xfconf = home / ".config/xfce4/xfconf/xfce-perchannel-xml"
            user_xfconf.mkdir(parents=True)
            (user_xfconf / "xfce4-desktop.xml").write_text(
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<channel name="xfce4-desktop" version="1.0">\n'
                '  <property name="backdrop" type="empty">\n'
                '    <property name="screen0" type="empty">\n'
                '      <property name="monitorscreen" type="empty">\n'
                '        <property name="workspace0" type="empty">\n'
                '          <property name="last-image" type="string" value="/usr/share/backgrounds/xfce/xfce-x.svg"/>\n'
                '        </property>\n'
                '      </property>\n'
                '    </property>\n'
                '  </property>\n'
                '</channel>\n'
            )
            session = Path(temporary) / "session"
            user_xfconf.chmod(0o555)
            try:
                desktop_theme.prepare_session_xfconf(home, XFCONF_DEFAULTS, session)
            finally:
                user_xfconf.chmod(0o755)
            self.assertEqual(
                self.read_prop(session / "xfce4-desktop.xml", "backdrop", "screen0", "monitorscreen", "workspace0", "last-image"),
                "/opt/secondfire-desktop/wallpaper.png",
            )


if __name__ == "__main__":
    unittest.main()
