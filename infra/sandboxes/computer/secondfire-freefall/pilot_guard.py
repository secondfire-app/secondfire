"""Stands beside the process that holds the browser, with the same line to it, for as long as that one lives.

Chromium lets go of what is on hold only once nobody has that line. So when the other process dies, or says nothing
for too long, everything is still on hold here: first the pages and their workers are closed, then the browser's
network process ends, with all that was handed to it, and only then the line is dropped. Nothing goes on.

pilot_guard.py <port> <line> <pid> <folder> <job>
"""
import contextlib
import os
import select
import signal
import sys
import time
from pathlib import Path

# The step that holds a browser can take 25 seconds, but never this long without a word to the browser.
STUCK_S = float(os.environ.get("SECONDFIRE_PILOT_STUCK_S", 20))
# How long the pages may take to be gone.
GONE_S = 4
KINDS = {"filter": [{"type": kind} for kind in ("page", "service_worker", "shared_worker")]}


def processes(client, kind):
    found = client.call("SystemInfo.getProcessInfo", timeout_s=GONE_S)["processInfo"]
    return [one["id"] for one in found if one["type"] == kind]


def there(client):
    """All that a site can be at work in, by its kind. An empty address does not say that a tab is empty."""
    found = client.call("Target.getTargets", KINDS)["targetInfos"]
    return {one["targetId"]: one for one in found if not one["url"].startswith("chrome")}


def clear(port):
    """Close all that could try again, then all that was already handed over."""
    import page_secrets
    from pilot_client import EMPTY, close_tabs

    with contextlib.closing(page_secrets.connect(port)) as client:
        def tell(method, params, session=None):
            with contextlib.suppress(RuntimeError, TimeoutError):
                return client.call(method, params, session_id=session, timeout_s=GONE_S)

        def shut(one):
            if one["type"] != "page":
                tell("Target.closeTarget", {"targetId": one["targetId"]})
                return
            session = (tell("Target.attachToTarget", {"targetId": one["targetId"], "flatten": True}) or {}).get("sessionId")
            tell("Emulation.setScriptExecutionDisabled", {"value": True}, session)
            frame = (tell("Page.getFrameTree", {}, session) or {}).get("frameTree", {}).get("frame", {})
            # The browser would wake these with no page open, to send what did not leave.
            tell("Storage.clearDataForOrigin", {"origin": frame.get("securityOrigin", ""), "storageTypes": "service_workers"}, session)
            tell("Page.navigate", {"url": EMPTY}, session)

        # The only tab that stays is one that no page knows.
        own = client.call("Target.createTarget", {"url": "about:blank"}, timeout_s=GONE_S)["targetId"]
        end, seen = time.monotonic() + GONE_S, set()
        while True:
            left = {target: one for target, one in there(client).items() if target != own}
            if not left or seen and time.monotonic() >= end:
                break
            for target in left.keys() - seen:
                shut(left[target])
            close_tabs(client, {target for target, one in left.items() if one["type"] == "page"}, GONE_S)
            seen |= left.keys()
            time.sleep(0.02)
        for pid in processes(client, "network.mojom.NetworkService") + (processes(client, "browser") if left else []):
            os.kill(pid, signal.SIGKILL)


def put_away(port, browser):
    try:
        clear(port)
    except Exception:  # noqa: BLE001
        # Without an answer nobody knows what is still open, so nothing of the browser stays.
        with contextlib.suppress(ProcessLookupError):
            os.kill(browser, signal.SIGKILL)


def guard(port, line, pid, place, job):
    import page_secrets

    with contextlib.closing(page_secrets.connect(port)) as client:
        if not processes(client, "network.mojom.NetworkService"):
            return
        browser, = processes(client, "browser")
    os.write(1, b"r")
    while True:
        if not select.select([0], [], [], STUCK_S)[0]:
            with contextlib.suppress(ProcessLookupError):
                os.kill(pid, signal.SIGKILL)
            break
        word = os.read(0, 4096)
        if b"x" in word:
            return
        if not word:
            break
    put_away(port, browser)
    from pilot_hold import leave_word

    with contextlib.suppress(OSError):
        leave_word(place, job, dict(sure=False))
    os.close(line)


if __name__ == "__main__":
    for name in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(name, signal.SIG_IGN)
    HERE = Path(__file__).resolve().parent
    sys.path[:0] = [str(HERE), str(HERE.parent), "/usr/local/lib/rakazo"]
    guard(int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), Path(sys.argv[4]), sys.argv[5])
