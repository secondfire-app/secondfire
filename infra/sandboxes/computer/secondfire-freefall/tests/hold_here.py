"""What holds the browser, in its own process as on a bot's computer. The screen of this machine is not looked at:
a person touches it when the file in PILOT_LAB_TOUCHED is there. `pilot_hold` starts this program by itself."""
import contextlib
import json
import os
import sys
import types
from pathlib import Path

from pilot_lab import load_browser

import page_secrets
import pilot_end
import pilot_hold


@contextlib.contextmanager
def input_guard():
    def idle(_age_ms):
        if os.path.exists(os.environ["PILOT_LAB_TOUCHED"]):
            raise ValueError("Screen interrupted")

    yield idle


def browser_process(port):
    with contextlib.closing(page_secrets.connect(port)) as client:
        return next(one["id"] for one in client.call("SystemInfo.getProcessInfo")["processInfo"] if one["type"] == "browser")


sys.modules["input_guard"] = types.SimpleNamespace(input_guard=input_guard, front_window=lambda _process, alone=False: True)
sys.modules["page_host"] = types.SimpleNamespace(browser_process=browser_process)
if os.environ.get("PILOT_LAB_ALONE"):
    # A computer where the guard cannot start.
    pilot_hold.HERE = Path("/nonexistent")
if os.environ.get("PILOT_LAB_LOST"):
    # A browser that does not say whether its pages are closed.
    pilot_hold.Hold.end = lambda _hold: dict(sure=False)
if os.environ.get("PILOT_LAB_STAYS"):
    # A browser that does not close a tab for whoever holds it.
    pilot_end.close_tabs = lambda _client, _targets, _within_s: set()
pilot_hold.serve(load_browser(), json.load(sys.stdin))
