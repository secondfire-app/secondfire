"""Browser evidence used by Freefall standing permissions."""
import runpy
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

import test_focus_or_launch
import test_page_browser


class FreefallTest(unittest.TestCase):
    def test_login_deadline_stops_pending_navigation_before_disconnecting(self):
        host = Path(__file__).parent / "secondfire-freefall" / "page_host.py"
        client_type = runpy.run_path(str(host))["LoginClient"]
        client = client_type.__new__(client_type)
        client.paused = []
        with patch.object(client, "call") as call, patch("time.monotonic", side_effect=[0, 4]):
            with self.assertRaises(TimeoutError):
                client.submit("tab", "frame", "https://login.example.test/session",
                              {}, 0, lambda _: None, lambda: True)
            call.assert_called_with("Page.stopLoading", session_id="tab")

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
