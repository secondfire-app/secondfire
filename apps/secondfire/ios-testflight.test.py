"""Offline checks for the unsigned iPhone build. scripts/checks/secondfire-ios-build.test.mjs runs them."""

import importlib.util
import os
import plistlib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name("ios-testflight.py")
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("testflight", SCRIPT)
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)


class Notice(unittest.TestCase):
    def test_it_names_the_exact_build(self):
        with tempfile.TemporaryDirectory() as name:
            summary = Path(name) / "summary.md"
            env = {**os.environ, "GITHUB_SHA": "a" * 40, "GITHUB_RUN_ID": "99", "GITHUB_STEP_SUMMARY": str(summary)}

            def write(**values):
                options = [part for key, value in values.items() for part in (f"--{key}", value)]
                return subprocess.run([sys.executable, SCRIPT, "notice", *options], env=env, capture_output=True).returncode

            values = {"version": "1.2.3", "build": "7.1", "sha256": "b" * 64}
            self.assertEqual(write(**{**values, "sha256": ""}), 1)
            env["GITHUB_REF"] = "refs/tags/secondfire/linea-attiva"
            self.assertEqual(write(**values), 1)
            self.assertFalse(summary.exists())
            env["GITHUB_REF"] = "refs/heads/secondfire/linea-attiva"
            self.assertEqual(write(**values), 0)
            for value in ("a" * 40, "99", env["GITHUB_REF"], tool.BUNDLE_ID, *values.values()):
                self.assertIn(f"`{value}`", summary.read_text())


class App(unittest.TestCase):
    INFO = {
        "CFBundleIdentifier": tool.BUNDLE_ID,
        "CFBundleDisplayName": "Secondfire",
        "CFBundleName": "Secondfire",
        "CFBundleShortVersionString": "1.2.3",
        "CFBundleVersion": "7.1",
        "CFBundleExecutable": "Secondfire",
        "DTPlatformName": "iphoneos",
        "DTXcodeBuild": tool.XCODE_BUILD,
        "UIBackgroundModes": ["audio"],
    }

    def problems(self, info=None, updates=False, add=None, version="1.2.3", build="7.1"):
        with tempfile.TemporaryDirectory() as name:
            app = Path(name)
            (app / "Info.plist").write_bytes(plistlib.dumps({**self.INFO, **(info or {})}))
            (app / "Expo.plist").write_bytes(plistlib.dumps({"EXUpdatesEnabled": updates}))
            for file in ("main.jsbundle", "PrivacyInfo.xcprivacy", "Secondfire"):
                (app / file).write_text("x")
            if add:
                (app / add).mkdir(parents=True)
            return tool.app_problems(app, version, build)

    def test_the_app_matches_the_release(self):
        self.assertEqual(self.problems(), [])
        for change in (
            {"info": {"CFBundleIdentifier": "com.example.other"}},
            {"info": {"CFBundleDisplayName": "Other"}},
            {"info": {"CFBundleName": "Other"}},
            {"info": {"DTPlatformName": "iphonesimulator"}},
            {"info": {"DTXcodeBuild": "27A9275"}},
            {"info": {"UIBackgroundModes": ["audio", "voip"]}},
            {"info": {"ITSAppUsesNonExemptEncryption": False}},
            {"info": {"CFBundleExecutable": "Missing"}},
            {"updates": True},
            {"version": "1.2.4"},
            {"build": "7.2"},
            {"add": "PlugIns/Widgets.appex"},
            {"add": "Watch/Watch.app"},
        ):
            self.assertEqual(len(self.problems(**change)), 1, change)


if __name__ == "__main__":
    unittest.main()
