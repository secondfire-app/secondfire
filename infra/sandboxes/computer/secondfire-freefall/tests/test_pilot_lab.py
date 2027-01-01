"""No browser outlives its test, however that ends."""
import contextlib
import os
import signal
import subprocess
import sys
import time
import unittest
import urllib.request
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pilot_lab
from pilot_lab import Lab

import page_secrets

STARTS = "import os, sys; from pilot_lab import Lab; lab = Lab({}); print(lab.browser_pid, lab.profile, flush=True); "
ENDS = {"exit": "os._exit(0)", "error": "raise SystemExit(1)", "term": "sys.stdin.read()", "kill": "sys.stdin.read()"}


def alive(group):
    try:
        os.killpg(group, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        # What macOS says of a group whose last process has just ended.
        return False
    return True


@unittest.skipUnless(os.environ.get("SECONDFIRE_PILOT_CHROMIUM"), "needs a Chromium")
class LabTest(unittest.TestCase):
    def test_a_reset_after_the_browser_lists_its_tabs_restarts_only_startup(self):
        launches = []
        starts, urlopen = Lab.starts, urllib.request.urlopen

        def start(lab, *args):
            try:
                return starts(lab, *args)
            finally:
                launches.append((lab.process, lab.profile, lab.way.listener))

        def interrupted(url, *args, **kwargs):
            if not launches and url.endswith("/json/version"):
                raise ConnectionResetError("browser disappeared during discovery")
            return urlopen(url, *args, **kwargs)

        with patch.object(Lab, "starts", start), patch.object(urllib.request, "urlopen", interrupted):
            with contextlib.closing(Lab({"/": "<title>Local test</title>"})) as lab:
                self.assertEqual(len(launches), 2)
                process, profile, listener = launches[0]
                self.assertIsNotNone(process.poll())
                self.assertFalse(Path(profile).exists())
                self.assertEqual(listener.fileno(), -1)
                lab.show("/")
                self.assertEqual(lab.js("document.title"), "Local test")
                self.assertEqual(lab.gets.count("/"), 1)

    def test_an_oversized_discovery_response_is_rejected_before_retrying(self):
        requests, refusals = [], []
        urlopen, discover = urllib.request.urlopen, page_secrets.discover_ws_url

        def oversized_once(url, *args, **kwargs):
            if url.endswith("/json/version"):
                requests.append(url)
                if len(requests) == 1:
                    with urlopen(url, *args, **kwargs) as version:
                        return BytesIO(version.read().ljust(1024 * 1024 + 1, b" "))
            return urlopen(url, *args, **kwargs)

        def watch_discovery(port):
            try:
                return discover(port)
            except RuntimeError as error:
                refusals.append(str(error))
                raise

        with (patch.object(urllib.request, "urlopen", oversized_once),
              patch.object(page_secrets, "discover_ws_url", watch_discovery),
              contextlib.closing(Lab({}))):
            self.assertEqual(refusals, ["CDP discovery response too large"])
            self.assertEqual(len(requests), 2)

    def test_a_reset_during_the_profile_check_closes_the_replaced_client(self):
        clients = []
        call = page_secrets.CdpClient.call

        def interrupted(client, method, *args, **kwargs):
            if not clients and method == "SystemInfo.getInfo":
                clients.append(client)
                raise ConnectionResetError("browser disappeared during the profile check")
            return call(client, method, *args, **kwargs)

        with patch.object(page_secrets.CdpClient, "call", interrupted):
            with contextlib.closing(Lab({})) as lab:
                self.assertEqual(len(clients), 1)
                self.assertIsNone(clients[0]._sock)
                self.assertIsNot(lab.client, clients[0])

    def test_an_unavailable_browser_has_attempt_deadlines_inside_the_total_deadline(self):
        now, attempts = 0, []

        def start(_lab, _headless, _flags, end):
            nonlocal now
            attempts.append((now, end))
            self.assertLessEqual(len(attempts), 3, "startup exceeded its total deadline")
            now = end
            return False

        clock = SimpleNamespace(monotonic=lambda: now, sleep=lambda _delay: None)
        with (patch.object(pilot_lab, "time", clock), patch.object(Lab, "starts", start),
              patch.object(pilot_lab, "BROWSER_START_S", 2),
              patch.object(pilot_lab, "BROWSER_START_TOTAL_S", 5)):
            with self.assertRaisesRegex(RuntimeError, "^Browser not ready$"):
                Lab({})
        self.assertEqual(attempts, [(0, 2), (2, 4), (4, 5)])

    def test_the_browser_and_its_profile_go_with_the_test(self):
        for name, end in ENDS.items():
            with self.subTest(name), subprocess.Popen(
                    [sys.executable, "-B", "-c", STARTS + end], cwd=Path(__file__).parent, text=True,
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE) as test:
                pid, profile = test.stdout.readline().split()
                self.assertTrue(alive(int(pid)))
                if name in ("term", "kill"):
                    test.send_signal(getattr(signal, f"SIG{name.upper()}"))
                test.wait(20)
                limit = time.monotonic() + 15
                while (alive(int(pid)) or Path(profile).exists()) and time.monotonic() < limit:
                    time.sleep(0.05)
                self.assertEqual((alive(int(pid)), Path(profile).exists()), (False, False))


if __name__ == "__main__":
    unittest.main()
