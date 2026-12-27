"""A refused desktop folder stops the image's browser commands before anything opens."""

import importlib.machinery
import importlib.util
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).parent


class DesktopRootTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.files = self.root / "files"
        self.files.mkdir()
        (self.files / "session-home.sh").write_text("")
        (self.files / "launch-paths.sh").write_text('secondfire_launch_path() { secondfire_path="$1"; }\n')

    def refuse(self, refused):
        (self.files / "desktop-root.sh").write_text("echo refused >&2\nexit 1\n" if refused else "")

    def test_the_browser_does_not_open_a_fallback_profile(self):
        text = (HERE / "rakazo-browser").read_text()
        text = text.replace("/opt/secondfire-desktop", str(self.files))
        text = text.replace("/tmp/secondfire-desktop", str(self.root / "runtime"))
        for refused in (False, True):
            with self.subTest(refused=refused):
                self.refuse(refused)
                home = self.root / f"home-{refused}"
                # No browser is on this path, so an accepted run ends where it looks for one.
                result = subprocess.run(
                    ["/bin/sh", "-c", text, "rakazo-browser"], capture_output=True, text=True, timeout=10,
                    env={"HOME": str(home), "DISPLAY": ":2", "PATH": "/usr/bin:/bin"},
                )
                self.assertEqual(home.exists(), not refused, result.stderr)
                if refused:
                    self.assertEqual((result.returncode, result.stderr), (1, "refused\n"))

    def test_focus_does_not_raise_a_window_it_guessed(self):
        loader = importlib.machinery.SourceFileLoader("focus_root", str(HERE / "rakazo-focus-or-launch"))
        helper = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(helper)
        for refused in (False, True):
            with self.subTest(refused=refused):
                self.refuse(refused)
                raised = []
                with patch.object(helper, "DESKTOP_ROOT_SCRIPT", str(self.files / "desktop-root.sh")), \
                        patch.object(helper, "matching_window", lambda *_: "0x1"), \
                        patch.object(helper, "activate", raised.append), \
                        patch.dict(os.environ, {"DISPLAY": ":2"}):
                    if refused:
                        with self.assertRaises(SystemExit) as stopped:
                            helper.main(["rakazo-browser"])
                        self.assertEqual(stopped.exception.code, 1)
                    else:
                        helper.main(["rakazo-browser"])
                self.assertEqual(raised, [] if refused else ["0x1"])


if __name__ == "__main__":
    unittest.main()
