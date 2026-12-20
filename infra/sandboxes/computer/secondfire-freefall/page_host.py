"""The managed browser is the only executor. The engine cannot see CDP or control the screen."""
import contextlib
import hashlib
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

import page_secrets
from input_guard import input_guard

HERE = Path(__file__).resolve().parent
RECORD_TARGET = (HERE / "target.js").read_text(encoding="utf-8")


def require(ok):
    if not ok:
        raise ValueError("Target unavailable")


def exchange(request, press):
    with subprocess.Popen(
        [sys.executable, "-I", "-B", "-S", str(HERE / "bridge.py")],
        env={"PATH": "/usr/bin:/bin"}, cwd=HERE, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, text=True,
    ) as engine:
        try:
            engine.stdin.write(json.dumps(request) + "\n")
            engine.stdin.flush()
            result = json.loads(engine.stdout.readline(256))
            if result == {"status": "execute"}:
                require(request["permission"] != "preview")
                engine.stdin.write(json.dumps({"verified": press()}) + "\n")
                engine.stdin.flush()
                result = json.loads(engine.stdout.readline(256))
                require(result == {"status": "verified"})
            else:
                require(request["permission"] == "preview" and result["status"] == "proposal")
                require(result["verdict"] in ("allow", "confirm"))
            require(engine.wait(timeout=2) == 0)
            return result
        finally:
            if engine.poll() is None:
                engine.kill()


def check_control(page, ref, label):
    node = page.control(ref, check_disabled=True)
    require(not node.frame and node.role == "button" and node.name == label)
    # Never scroll an offscreen control into view during a preview.
    (box,) = page.ab.batch([["get", "box", f"@{ref}"]])
    require(box and page.purchases().click(box, False) is None)


def check_accessibility(client, session, box, label):
    point = dict(x=box["x"] + box["width"] // 2, y=box["y"] + box["height"] // 2)
    hit = client.call("DOM.getNodeForLocation", point, session_id=session)
    node = hit["backendNodeId"]
    tree = client.call("Accessibility.getPartialAXTree", {"backendNodeId": node}, session_id=session)
    buttons = [entry for entry in tree["nodes"] if entry.get("role", {}).get("value") == "button"]
    require(len(buttons) == 1 and not buttons[0]["ignored"] and buttons[0]["name"]["value"] == label)
    return buttons[0]["backendDOMNodeId"]


def run_session(browser, port, args):
    target, url = browser.front_tab(port)
    address = urlsplit(url)
    local = address.scheme == "http" and address.hostname == "localhost"
    require((address.scheme == "https" or local) and address.hostname and "@" not in address.netloc)
    require(f"{address.scheme}://{address.netloc}" == args["site"])
    ref, label = args["ref"], args["label"]
    require(re.fullmatch(r"e[0-9]{1,10}", ref) and label and len(label) <= 80)
    approved = args.get("proposal")
    require((args["permission"] == "preview") == (approved is None))

    with contextlib.ExitStack() as stack:
        check_input = stack.enter_context(input_guard())
        page = browser.PageBrowser(port, target, browser.AgentBrowser(port))
        stack.callback(page.close)
        check_control(page, ref, label)
        client = page_secrets.connect(port)
        stack.callback(client.close)
        session = page_secrets.attach(client, target)
        frame = page_secrets.main_frame(client, session)
        window = client.call("Browser.getWindowForTarget", {"targetId": target})["windowId"]
        require(frame["url"] == url and frame["securityOrigin"] == args["site"])

        def on_page(operation, **extra):
            require(browser.front_tab(port) == (target, url))
            current = page_secrets.main_frame(client, session)
            require((current["id"], current["loaderId"]) == (frame["id"], frame["loaderId"]))
            require(client.call("Browser.getWindowForTarget", {"targetId": target})["windowId"] == window)
            spec = dict(site=args["site"], company=args["company"], label=label, **extra)
            return page_secrets.call_with(client, session, client.context_id, RECORD_TARGET, operation, spec)

        before = on_page("inspect" if approved else "prepare")
        # Chromium may reset the idle clock while capturing a frame. Check the
        # gap first, then rely on the current session's independent XInput2 guard.
        check_input(on_page("age") if approved else 0)
        box = before["box"]
        node = check_accessibility(client, session, box, label)
        clip = dict(x=box["x"] + box["scrollX"], y=box["y"] + box["scrollY"],
                    width=box["width"], height=box["height"], scale=1)
        jpeg = client.call("Page.captureScreenshot", {
            "format": "jpeg", "quality": 85, "clip": clip, "captureBeyondViewport": False,
        }, session_id=session)["data"]
        require(on_page("inspect") == before)
        check_input(0)
        context = [target, url, window, frame["loaderId"], node, before, args["company"], label, ref, jpeg]
        fingerprint = hashlib.sha256(json.dumps(context, sort_keys=True).encode()).hexdigest()
        if approved:
            require(approved["fingerprint"] == fingerprint and approved["record"] == before["record"])
            require(approved["expiresAt"] > time.time() * 1000)

        deadline = time.monotonic() + 12

        def press():
            require(approved and args["permission"] in ("once", "grant"))
            check_control(page, ref, label)
            require(check_accessibility(client, session, box, label) == node)
            require(on_page("inspect") == before)
            require(time.monotonic() < deadline)
            check_input(0)
            require(on_page("press", token=before["token"], expiresAt=approved["expiresAt"]) is True)
            verified = on_page("verify") is True
            check_input(0)
            return verified

        result = exchange(dict(
            label=label, jpeg=jpeg, permission=args["permission"],
            expected=approved["verdict"] if approved else None,
        ), press)
        if approved:
            return dict(ok=True, completed=1, verified=True)
        require(on_page("arm") is True)
        check_input(0)
        return dict(ok=True, proposal=dict(
            record=before["record"], fingerprint=fingerprint, verdict=result["verdict"],
        ))


def run(browser, raw):
    preview = False
    try:
        args = json.loads(raw)
        preview = args["permission"] == "preview"
        result = run_session(browser, browser.cdp_port(), args)
    except Exception:
        # Never suggest a raw click, disclose page contents or retry an interrupted action.
        result = dict(ok=False, stopped=True, uncertain=not preview, error="freefall_stopped")
    print(json.dumps(result))
    return 0
