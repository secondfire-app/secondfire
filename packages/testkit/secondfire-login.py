"""Drive the real bot host against an offline Playwright profile."""
import contextlib
import json
from pathlib import Path
import sys
import types
from unittest.mock import patch

computer = Path(__file__).resolve().parents[2] / "infra/sandboxes/computer"
sys.path[:0] = [str(computer), str(computer / "secondfire-freefall")]
import page_host
from test_page_browser import helper as browser

spec = json.load(sys.stdin)
args = spec["command"]
port = int(sys.argv[1])
# This script stands in for the supervisor, so every click gets its go.
unguarded = page_host.Input(
    lambda age: None, types.SimpleNamespace(pressing=contextlib.nullcontext, go=lambda: None))


def disconnect(commands, **_):
    assert commands == [["close"]]
    if spec.get("recording"):
        raise ValueError("Recorder still attached")


with patch.object(page_host, "public_form", wraps=page_host.public_form) as preview, \
        patch.object(browser.AgentBrowser, "batch", side_effect=disconnect) as recorder:
    try:
        if "screen" in args:
            print(json.dumps(page_host.screen_step(browser, port, args, unguarded)))
            sys.exit(0)
        result = page_host.login_session(browser, port, args, unguarded)
        if args["permission"] == "preview":
            assert preview.call_count == int(result["proposal"]["opens"])
            recorder.assert_not_called()
        else:
            preview.assert_not_called()
            recorder.assert_called_once()
    except page_host.LoginChanged:
        result = dict(ok=False, changed=True)
    except (TimeoutError, ValueError):
        result = dict(ok=False, stopped=True)
    print(json.dumps(result))
