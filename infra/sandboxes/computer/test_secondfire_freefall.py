"""Browser evidence used by Freefall standing permissions."""
import runpy
import subprocess
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import test_focus_or_launch
import test_page_browser


class FreefallTest(unittest.TestCase):
    def test_login_disconnects_request_recording_before_dispatch_or_aborts(self):
        host = Path(__file__).parent / "secondfire-freefall" / "page_host.py"
        login_step = runpy.run_path(str(host))["login_step"]
        events = []
        values = dict(username="test@example.test", password="example-only-value")

        def batch(commands, **_):
            if commands == [["close"]]:
                if fail:
                    raise RuntimeError("Still recording")
                events.append("disconnected")
                return [{}]
            return [dict(x=0, y=0, width=80, height=20)]

        def on_page(operation, **spec):
            if operation == "execute":
                self.assertEqual(events, ["disconnected"])
                self.assertEqual(spec["values"], values)
                events.append("submitted")
                return True
            self.assertNotIn("values", spec)
            return dict(token="test", age=0, path="/session")

        button = SimpleNamespace(frame=None, name="Sign in", role="button")
        page = SimpleNamespace(control=lambda *a, **k: button, ab=SimpleNamespace(batch=batch),
                               purchases=lambda: SimpleNamespace(click=lambda *a: None))
        args = dict(site="https://login.example.test", label=button.name, ref="e1", company="Demo",
                    permission="preview", login=dict(step="submit", session="test"))
        preview = login_step(page, args, ["tab"], lambda age: None, on_page)
        args.update(permission="once", proposal=dict(**preview["proposal"], expiresAt=4102444800000))
        args["login"]["values"] = values
        fail = True
        self.assertEqual(args["proposal"]["path"], "/session")
        with self.assertRaises(ValueError):
            login_step(page, {**args, "proposal": dict(args["proposal"], path="/other")},
                       ["tab"], lambda age: None, on_page)
        with self.assertRaises(RuntimeError):
            login_step(page, args, ["tab"], lambda age: None, on_page)
        self.assertEqual(events, [])
        fail = False
        result = login_step(page, args, ["tab"], lambda age: None, on_page)
        self.assertEqual(events, ["disconnected", "submitted"])
        self.assertEqual(result, dict(ok=True, completed=1, verified=True))

    def test_only_top_level_controls_are_eligible_even_without_a_frame_ref(self):
        for frame in ("Iframe [ref=e9]", "Iframe"):
            with self.subTest(frame=frame):
                browser = test_page_browser.FakeAgentBrowser(
                    tree=f'- button "Save" [ref=e8]\n- {frame}\n  - button "Pay" [ref=e10]',
                    sources={"e9": "https://other.example.test/"},
                )
                result, _ = test_page_browser.SnapshotTest().snapshot(browser)
                levels = {el["ref"]: el["topLevel"] for el in result["elements"]}
                self.assertTrue(levels["e8"])
                self.assertFalse(levels["e10"])

    def test_observation_marks_a_visible_browser_even_when_a_terminal_has_focus(self):
        control = test_focus_or_launch.control

        def run(argv, **kwargs):
            if argv[0] == "import":
                return subprocess.CompletedProcess(argv, 0, b"png", b"")
            output = {"getactivewindow": "8", "getwindowname": "Terminal"}.get(argv[1], "")
            if argv[:4] == ["xdotool", "search", "--onlyvisible", "--class"]:
                self.assertEqual(argv[4], "shared-pattern")
                output = "9"
            return subprocess.CompletedProcess(argv, 0, output, "")

        with patch.object(control, "native_capture", return_value=None), patch.object(
            control.subprocess, "run", side_effect=run
        ):
            window = control.capture(":100", "shared-pattern")["activeWindow"]
        self.assertEqual(window["title"], "Terminal")
        self.assertTrue(window["browserVisible"])
