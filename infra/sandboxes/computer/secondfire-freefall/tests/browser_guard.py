"""Starts a test's browser and ends it, with all its processes and its profile, when whoever asked is gone.

`browser_guard.py <profile> <browser> [arguments]`. Whoever asked holds this program's standard input: however
it ends, also killed, that closes.
"""
import contextlib
import os
import shutil
import signal
import subprocess
import sys
import threading
import time


def main():
    profile, *command = sys.argv[1:]
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit())
    browser = None
    try:
        browser = subprocess.Popen([*command[:1], f"--user-data-dir={profile}", *command[1:]],
                                   stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, start_new_session=True)
        # One that a test ended is gone at once, as on a bot's computer.
        threading.Thread(target=browser.wait, daemon=True).start()
        print(browser.pid, flush=True)
        sys.stdin.buffer.read()
    finally:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        if browser:
            # One that was asked to close still removes, on a Mac, the copy of the program that it made of itself.
            end = time.monotonic() + 3
            with contextlib.suppress(ProcessLookupError):
                while browser.poll() is not None and time.monotonic() < end:
                    with contextlib.suppress(PermissionError):
                        os.killpg(browser.pid, 0)
                    time.sleep(0.05)
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(browser.pid, signal.SIGKILL)
            browser.wait()
        # Its other processes may still write for a moment.
        for _ in range(50):
            shutil.rmtree(profile, ignore_errors=True)
            if not os.path.exists(profile):
                break
            time.sleep(0.1)


if __name__ == "__main__":
    main()
