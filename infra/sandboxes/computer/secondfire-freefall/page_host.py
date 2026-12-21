"""The managed browser is the only executor. The engine cannot see CDP or control the screen."""
import base64
import contextlib
import hashlib
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote_plus, urlsplit

import page_secrets

HERE = Path(__file__).resolve().parent
NAVIGATION_TARGET = (HERE / "navigation.js").read_text(encoding="utf-8")
LOGIN_TARGET = (HERE / "login.js").read_text(encoding="utf-8")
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


class LoginClient(page_secrets.CdpClient):
    """Keep the request paused until the isolated click and the network agree."""

    def __init__(self, port):
        super().__init__(page_secrets.discover_ws_url(port))
        self.paused = []
        self.connect()

    def _handle_event(self, message):
        if message.get("method") == "Fetch.requestPaused":
            self.paused.append(message)
        else:
            super()._handle_event(message)

    def next_request(self, session, timeout):
        deadline = time.monotonic() + timeout
        while not self.paused:
            remaining = deadline - time.monotonic()
            require(remaining > 0)
            self._sock.settimeout(remaining)
            self._handle_event(json.loads(self._read_frame()))
        event = self.paused.pop(0)
        require(event["sessionId"] == session)
        return event["params"]

    def submit(self, session, frame, destination, values, expires, check_input, click):
        self.call("Network.setBypassServiceWorker", {"bypass": True}, session_id=session)
        self.call("Fetch.enable", {}, session_id=session)
        try:
            return self._post(session, frame, destination, values, expires, check_input, click())
        except TimeoutError:
            # Do not let a pending navigation resume when the CDP connection closes.
            self.call("Page.stopLoading", session_id=session)
            raise
        finally:
            while self.paused:
                self.block(session, self.next_request(session, 0)["requestId"])

    def block(self, session, request_id):
        self.call("Fetch.failRequest", dict(requestId=request_id, errorReason="BlockedByClient"),
                  session_id=session)

    def _post(self, session, frame, destination, values, expires, check_input, result):
        # Even a cancelled click can have scheduled a navigation from a page listener.
        request = self.next_request(session, 3 if result else 1)
        request_id = request["requestId"]
        wire = request["request"]
        try:
            require(result and not self.paused and request["frameId"] == frame)
            require(request["resourceType"] == "Document" and not request.get("redirectedRequestId"))
            require(wire["method"] == "POST" and wire["url"] == destination)
            require(wire["postData"] == result["body"])
            # Substitute only after the native POST is paused. Neither a forced GET
            # nor a disconnected debugger can send anything but random placeholders.
            body = wire["postData"]
            for field in ("username", "password"):
                marker = quote_plus(result["markers"][field])
                require(body.count(marker) == 1)
                body = body.replace(marker, quote_plus(values[field]))
            check_input(0)
            require(expires > time.time() * 1000)
        except Exception:
            self.block(session, request_id)
            raise
        self.call("Fetch.continueRequest", dict(requestId=request_id, interceptResponse=True,
                                               postData=base64.b64encode(body.encode()).decode()),
                  session_id=session)
        # Reject redirects that would replay the POST body to another URL.
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            response = self.next_request(session, deadline - time.monotonic())
            if (response["requestId"] == request_id and "responseStatusCode" in response
                    and response["responseStatusCode"] not in (307, 308)):
                self.call("Fetch.continueRequest", dict(requestId=request_id), session_id=session)
                return True
            self.block(session, response["requestId"])
            require(response["requestId"] != request_id)
        raise TimeoutError("Login response unavailable")


def login_step(page, args, identity, check_input, on_page):
    login = args["login"]
    step = login["step"]
    approved = args.get("proposal")
    require(args["site"].startswith("https://") and args["permission"] in ("preview", "once"))
    require(step in ("username", "password", "submit"))
    require(("values" in login) == bool(approved and step == "submit"))
    ref = args["ref"]
    node = page.control(ref, check_disabled=True)
    require(not node.frame and node.name == args["label"])
    require(node.role == ("button" if step == "submit" else "textbox"))
    (box,) = page.ab.batch([["get", "box", f"@{ref}"]])
    require(box and (step != "submit" or page.purchases().click(box, False) is None))
    spec = dict(step=step, session=login["session"], box=box)
    current = on_page("inspect" if approved else "prepare", **spec)
    check_input(current["age"])
    path = dict(path=current["path"]) if step == "submit" else {}
    context = [identity, ref, args["label"], args["company"], spec, current["token"], path]
    fingerprint = hashlib.sha256(json.dumps(context, sort_keys=True).encode()).hexdigest()
    if not approved:
        return dict(ok=True, proposal=dict(record=step, fingerprint=fingerprint, verdict="confirm", **path))
    require(approved["fingerprint"] == fingerprint and approved["verdict"] == "confirm")
    require(approved["record"] == step and approved["expiresAt"] > time.time() * 1000)
    # The attached agent-browser daemon keeps POST bodies in its request log.
    # Disconnect it before submitting via the independent isolated CDP session.
    if step == "submit":
        require(approved["path"] == current["path"])
        page.ab.batch([["close"]], timeout=4)
    check_input(0)
    require(on_page("execute", **spec, token=current["token"], expiresAt=approved["expiresAt"],
                    values=login.get("values")) is True)
    check_input(0)
    return dict(ok=True, completed=1, verified=True)


def navigation_step(page, args, identity, check_input, on_page, client, session):
    nav = args["navigation"]
    approved = args.get("proposal")
    index = nav.get("index")
    capture = index is None
    require(not args.get("login") and (not capture or not approved))
    require(not nav.get("start") or capture)
    operation = "start" if nav.get("start") else "inspect" if capture or approved else "prepare"
    before = on_page(operation, navigation=nav)
    check_input(on_page("age", navigation=nav))
    images = []
    for item, box in zip(nav["sections"], before["boxes"], strict=True):
        node = page.control(item["ref"], check_disabled=True)
        require(not node.frame and node.name == item["label"] and node.role in ("link", "menuitem", "tab"))
        (actual,) = page.ab.batch([["get", "box", "@" + item["ref"]]])
        require(actual and all(abs(actual[key] - box[key]) < 2 for key in box))
        require(page.purchases().click(actual, False) is None)
        clip = dict(box, x=box["x"] + before["scrollX"], y=box["y"] + before["scrollY"], scale=1)
        images.append(client.call("Page.captureScreenshot", {
            "format": "jpeg", "quality": 85, "clip": clip, "captureBeyondViewport": False,
        }, session_id=session)["data"])
    require(before == on_page("inspect", navigation=nav))
    check_input(0)
    if capture:
        require(not before["pending"] and on_page("arm", navigation=nav) is True)
        return dict(ok=True, navigationFrames=images)
    selected = nav["sections"][index]
    require((selected["ref"], selected["label"]) == (args["ref"], args["label"]))
    require(before["pending"]["index"] == index)
    fingerprint = hashlib.sha256(json.dumps(
        [identity, nav, before, images, args["company"]], sort_keys=True).encode()).hexdigest()
    if not approved:
        require(on_page("arm", navigation=nav) is True)
        return dict(ok=True, proposal=dict(record=selected["id"], fingerprint=fingerprint, verdict="allow"))
    require(approved["fingerprint"] == fingerprint and selected["id"] == approved["record"])
    require(approved["expiresAt"] > time.time() * 1000)
    check_input(0)
    require(on_page("press", navigation=nav, token=before["pending"]["token"],
                    expiresAt=approved["expiresAt"]) is True)
    check_input(0)
    require(on_page("arm", navigation=nav) is True)
    return dict(ok=True, completed=1, verified=True)


def run_session(browser, port, args):
    from input_guard import input_guard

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
        login = "login" in args
        navigation = "navigation" in args
        if not login and not navigation:
            check_control(page, ref, label)
        client = LoginClient(port) if login else page_secrets.connect(port)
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
            def call():
                return page_secrets.call_with(client, session, client.context_id,
                                              NAVIGATION_TARGET if navigation else LOGIN_TARGET if login else RECORD_TARGET, operation, spec)

            if login and operation == "execute" and spec["step"] == "submit":
                return client.submit(session, frame["id"], args["site"] + approved["path"],
                                     spec["values"], approved["expiresAt"], check_input, call)
            return call()

        if navigation:
            return navigation_step(page, args, [target, url, window, frame["loaderId"]], check_input,
                                   on_page, client, session)
        if login:
            return login_step(page, args, [target, url, window, frame["loaderId"]], check_input, on_page)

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
