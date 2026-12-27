"""No browser outlives its test, however that ends."""
import os
import signal
import subprocess
import sys
import time
import unittest
from pathlib import Path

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
