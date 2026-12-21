"""Stop on the bot computer: the helper rechecks Stop before every click."""
import contextlib
import hashlib
import io
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
# Append, so the staged runtime the runner put first keeps precedence.
sys.path += [str(HERE.parent), str(HERE.parent.parent)]
import stop  # noqa: E402

KEY = hashlib.sha256(b"run-1:1").hexdigest()
SITE = "https://desk.example.test"


class StopMarkerTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patcher = patch.object(stop, "ROOT", folder.name)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.root = Path(folder.name)

    def test_a_click_cannot_start_after_stop(self):
        guard = stop.Guard(KEY)
        guard.check()
        self.assertEqual(stop.stop(KEY), {"ok": True, "stopped": True, "started": False})
        with self.assertRaises(ValueError):
            guard.check()
        clicked = []
        with self.assertRaises(ValueError), guard.pressing():
            clicked.append(True)
        self.assertEqual(clicked, [])
        self.assertFalse(stop.stop(KEY)["started"])

    def test_stop_reports_a_click_already_under_way(self):
        guard = stop.Guard(KEY)
        with guard.pressing():
            self.assertTrue(stop.stop(KEY)["started"])
        self.assertFalse(stop.stop(KEY)["started"])

    def test_a_failed_click_still_counts_as_started(self):
        with self.assertRaises(RuntimeError), stop.Guard(KEY).pressing():
            raise RuntimeError("Page closed")
        self.assertTrue(stop.stop(KEY)["started"])

    def test_a_planted_link_stops_without_writing_through_it(self):
        target = self.root / "elsewhere"
        target.write_text("kept", encoding="utf-8")
        os.symlink(target, self.root / f"secondfire-freefall-stop-{KEY}")
        self.assertTrue(stop.stop(KEY)["ok"])
        self.assertEqual(target.read_text(encoding="utf-8"), "kept")
        with self.assertRaises(ValueError):
            stop.Guard(KEY).check()

    def test_a_missing_or_malformed_key_allows_no_click(self):
        for key in (None, "", "run-1:1", KEY.upper()):
            with self.subTest(key=key), self.assertRaises(ValueError):
                stop.Guard(key)


class PageHostStopTest(unittest.TestCase):
    """Stop arrives while the helper is between its last checks and the click."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for patcher in (
            patch.object(stop, "ROOT", folder.name),
            patch.dict(os.environ, {"SECONDFIRE_FREEFALL_STOP_KEY": KEY}),
            patch.dict(sys.modules, {"input_guard": types.SimpleNamespace(input_guard=no_input)}),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        import page_host

        self.host = page_host
        self.operations = []
        self.tabs = []

    def front_tab(self, _port):
        self.tabs.append(True)
        return "tab", SITE + "/"

    def screen_call(self, _client, _session, _world, operation, _spec):
        self.operations.append(operation)
        if operation == "age":
            stop.stop(KEY)
            return 0
        return {"done": True}

    def run_screen(self):
        browser = types.SimpleNamespace(front_tab=self.front_tab, cdp_port=lambda: 0)
        client = types.SimpleNamespace(context_id=1, close=lambda: None)
        frame = {"url": SITE + "/", "securityOrigin": SITE}
        request = {
            "site": SITE, "permission": "once", "screen": {},
            "proposal": {"verdict": "confirm", "record": "canvas"},
        }
        output = io.StringIO()
        with patch.object(self.host.page_secrets, "connect", return_value=client), \
                patch.object(self.host.page_secrets, "attach", return_value="session"), \
                patch.object(self.host.page_secrets, "main_frame", return_value=frame), \
                patch.object(self.host, "screen_call", side_effect=self.screen_call), \
                contextlib.redirect_stdout(output):
            self.host.run(browser, json.dumps(request))
        return json.loads(output.getvalue())

    def test_the_click_is_refused_when_stop_arrives_after_the_last_check(self):
        result = self.run_screen()
        self.assertEqual(self.operations, ["age"])
        self.assertEqual(result["error"], "freefall_stopped")
        self.assertFalse(stop.stop(KEY)["started"])

    def test_no_click_without_the_stop_key(self):
        with patch.dict(os.environ, {"SECONDFIRE_FREEFALL_STOP_KEY": ""}):
            result = self.run_screen()
        self.assertEqual((self.operations, self.tabs), ([], []))
        self.assertEqual(result["error"], "freefall_stopped")


@contextlib.contextmanager
def no_input():
    yield lambda _age: None


if __name__ == "__main__":
    unittest.main()
