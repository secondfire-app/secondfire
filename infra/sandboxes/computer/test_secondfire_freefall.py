"""Browser evidence used by Freefall standing permissions."""
import runpy
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

import test_focus_or_launch
import test_page_browser


class FreefallTest(unittest.TestCase):
    def test_login_preview_is_anonymous_and_never_follows_a_redirect(self):
        host = Path(__file__).parent / "secondfire-freefall" / "page_host.py"
        public_form = runpy.run_path(str(host))["public_form"]
        with patch("http.client.HTTPSConnection") as https:
            connection = https.return_value
            response = connection.getresponse.return_value.__enter__.return_value
            response.status = 302
            with self.assertRaises(ValueError):
                public_form("https://login.example.test/sign-in")
            https.assert_called_once_with("login.example.test", timeout=5)
            connection.request.assert_called_once_with("GET", "/sign-in", headers={"Accept": "text/html"})
            response.read.assert_not_called()
            response.status = 200
            response.headers.get_content_type.return_value = "text/html"
            response.read.return_value = b"<form></form>"
            self.assertEqual(public_form("https://login.example.test/sign-in"), "<form></form>")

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
