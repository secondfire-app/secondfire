"""The managed browser is the only executor. The engine cannot see CDP or control the screen."""
import base64
import contextlib
import hashlib
import json
import os
import queue
import re
import subprocess
import sys
import threading
import time
from pathlib import Path
from urllib.parse import quote_plus, unquote, unquote_plus, urlsplit

import page_secrets

HERE = Path(__file__).resolve().parent
NAVIGATION_TARGET = (HERE / "navigation.js").read_text(encoding="utf-8")
SCREEN_TARGET = (HERE / "screen.js").read_text(encoding="utf-8")
LOGIN_TARGET = (HERE / "login.js").read_text(encoding="utf-8")
RECORD_TARGET = (HERE / "target.js").read_text(encoding="utf-8")


def require(ok):
    if not ok:
        raise ValueError("Target unavailable")


class Gate:
    """The supervisor answers each click on stdin. No click runs without its go."""

    PRESS = b"\nSECONDFIRE-FREEFALL-PRESS\n"

    def __init__(self, read=lambda: os.read(0, 64), closed=lambda: os._exit(130)):
        self.answers = queue.SimpleQueue()
        self.read, self.closed = read, closed

    def start(self):
        threading.Thread(target=self.watch, daemon=True).start()
        return self

    def watch(self):
        # The supervisor owns this pipe. Losing it ends the helper before another click.
        pending = b""
        try:
            while len(pending) <= 64 and (chunk := self.read()):
                *lines, pending = (pending + chunk).split(b"\n")
                for line in lines:
                    self.answers.put(line == b"go")
        finally:
            self.answers.put(False)
            self.closed()

    def go(self):
        # A late answer to an earlier press never passes for this one's go.
        while not self.answers.empty():
            if not self.answers.get_nowait():
                require(False)
        os.write(2, self.PRESS)
        try:
            go = self.answers.get(timeout=5)
        except queue.Empty:
            go = False
        require(go)

    @contextlib.contextmanager
    def pressing(self):
        self.go()
        yield


class Input:
    """The input checks, and the supervisor's go right before each click."""

    def __init__(self, check_input, gate):
        self.check_input, self.gate = check_input, gate

    def __call__(self, age_ms):
        self.check_input(age_ms)

    def pressing(self):
        return self.gate.pressing()

    def go(self):
        self.gate.go()


@contextlib.contextmanager
def guarded_input(gate):
    from input_guard import input_guard

    with input_guard() as check_input:
        yield Input(check_input, gate)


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


def check_accessibility(client, session, box, label=None):
    point = dict(x=int(box["x"] + box["width"] / 2), y=int(box["y"] + box["height"] / 2))
    hit = client.call("DOM.getNodeForLocation", point, session_id=session)
    node = hit["backendNodeId"]
    tree = client.call("Accessibility.getPartialAXTree", {"backendNodeId": node}, session_id=session)
    role = "textbox" if label is None else "button"
    matches = [entry for entry in tree["nodes"] if entry.get("role", {}).get("value") == role]
    require(len(matches) == 1 and not matches[0]["ignored"])
    name = matches[0]["name"]["value"]
    require(name and (label is None or name == label))
    return matches[0]["backendDOMNodeId"]


class LoginClient(page_secrets.CdpClient):
    """Keep the request paused until the isolated click and the network agree."""

    def __init__(self, port):
        super().__init__(page_secrets.discover_ws_url(port))
        self.paused = []
        self.opening = None
        self.connect()

    def open_login(self, entry):
        target = self.call("Target.createTarget", {"url": "about:blank"})["targetId"]
        session = page_secrets.attach(self, target)
        self.opening = (session, entry)
        self.loaded = False
        self.call("Network.setBypassServiceWorker", {"bypass": True}, session_id=session)
        self.call("Fetch.enable", {"patterns": [{"resourceType": "Document"}]}, session_id=session)
        try:
            nav = self.call("Page.navigate", {"url": entry}, session_id=session)
            if nav.get("errorText") or not nav.get("loaderId"):
                raise LoginChanged()
            deadline = time.monotonic() + 7
            while not self.loaded:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError("Login page unavailable")
                self._sock.settimeout(remaining)
                self._handle_event(json.loads(self._read_frame()))
            frame = page_secrets.main_frame(self, session)
            if frame["url"] != entry or frame["loaderId"] != nav["loaderId"]:
                raise LoginChanged()
            self.context_id = page_secrets.world_in(self, session, frame["id"])
            return target, session, frame
        finally:
            self.opening = None
            self.call("Fetch.disable", session_id=session)

    def _handle_event(self, message):
        if self.opening and message.get("sessionId") == self.opening[0]:
            session, entry = self.opening
            if message.get("method") == "Page.loadEventFired":
                self.loaded = True
            if message.get("method") == "Fetch.requestPaused":
                params = message["params"]
                request = params["request"]
                if entry and request["method"] == "GET" and request["url"] == entry:
                    self.opening = (session, None)
                    self.call("Fetch.continueRequest", {"requestId": params["requestId"]}, session_id=session)
                else:
                    self.block(session, params["requestId"])
                return
        if message.get("method") == "Fetch.requestPaused":
            self.paused.append(message)
        else:
            super()._handle_event(message)

    def next_request(self, session, timeout):
        deadline = time.monotonic() + timeout
        while not self.paused:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("Login request unavailable")
            self._sock.settimeout(remaining)
            self._handle_event(json.loads(self._read_frame()))
        event = self.paused.pop(0)
        require(event["sessionId"] == session)
        return event["params"]

    def submit(self, session, frame, destination, values, expires, check_input, click):
        self.call("Network.setBypassServiceWorker", {"bypass": True}, session_id=session)
        self.call("Fetch.enable", {}, session_id=session)
        try:
            # The click is a gesture of its own: it waits for its go, like the values after it.
            check_input.go()
            result = click()
            if result is None:
                raise LoginChanged()
            return self._post(session, frame, destination, values, expires, check_input, result)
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
            # Last, right before the real values leave: a stopped run gets no go.
            check_input.go()
        except Exception:
            self.block(session, request_id)
            raise
        self.call("Fetch.continueRequest", dict(requestId=request_id, interceptResponse=True,
                                               postData=base64.b64encode(body.encode()).decode()),
                  session_id=session)
        # Chromium converts a POST into a bodyless GET for these three statuses.
        # Never release a redirect that can replay the POST body.
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            response = self.next_request(session, deadline - time.monotonic())
            status = response.get("responseStatusCode")
            if (response["requestId"] == request_id and status is not None
                    and (not 300 <= status < 400 or status in (301, 302, 303))):
                if getattr(self, "screen_site", None) and not 200 <= status < 400:
                    self.block(session, response["requestId"])
                    raise ValueError("Login failed")
                self.call("Fetch.continueRequest", dict(requestId=request_id), session_id=session)
                if status in (301, 302, 303):
                    follow = self.next_request(session, deadline - time.monotonic())
                    get = follow["request"]
                    try:
                        require(follow.get("redirectedRequestId") == request_id and follow["frameId"] == frame)
                        require(follow["resourceType"] == "Document" and get["method"] == "GET")
                        require(not get.get("hasPostData") and not get.get("postData"))
                        url = urlsplit(get["url"])
                        require(url.scheme == "https" and url.username is None and url.password is None)
                        if getattr(self, "screen_site", None):
                            require("https://" + url.netloc == self.screen_site)
                        path, query = unquote(url.path), unquote_plus(url.query)
                        require(not any(value in path or value in query for value in values.values()))
                    except Exception:
                        self.block(session, follow["requestId"])
                        raise
                    self.call("Fetch.continueRequest", {"requestId": follow["requestId"]}, session_id=session)
                return True
            self.block(session, response["requestId"])
            require(response["requestId"] != request_id)
        raise TimeoutError("Login response unavailable")


class LoginChanged(Exception):
    """Only before the host has attempted any input."""


def public_form(client, entry, site):
    # Let Chromium apply its own user agent and proxy configuration. A fresh
    # context has no session cookies, service workers or stored HTTP auth.
    context = client.call("Target.createBrowserContext", {"disposeOnDetach": True})["browserContextId"]
    try:
        target = client.call("Target.createTarget", {
            "url": "about:blank", "browserContextId": context, "background": True,
        })["targetId"]
        session = page_secrets.attach(client, target)
        client.call("Fetch.enable", {"patterns": [{"requestStage": "Response"}]}, session_id=session)
        page_secrets.call_with(client, session, client.context_id,
                               "function(url) { location.assign(url); return true; }", entry)
        # Read the first response while paused, before committing any page,
        # following a redirect, fetching subresources or running site scripts.
        event = client.next_request(session, 5)
        require(event["request"]["url"] == entry and event["request"]["method"] == "GET"
                and event["resourceType"] == "Document" and event.get("responseStatusCode") == 200)
        headers = {h["name"].lower(): h["value"] for h in event["responseHeaders"]}
        require(headers.get("content-type", "").split(";")[0].strip().lower() == "text/html")
        stream = client.call("Fetch.takeResponseBodyAsStream", {"requestId": event["requestId"]},
                             session_id=session)["stream"]
        data = bytearray()
        while True:
            chunk = client.call("IO.read", {"handle": stream, "size": 65536}, session_id=session)
            data.extend(base64.b64decode(chunk["data"]) if chunk.get("base64Encoded")
                        else chunk["data"].encode())
            require(len(data) <= 512 * 1024)
            if chunk["eof"]:
                break
        # A renderer with a pending navigation can defer Runtime calls. Use
        # a separate empty document, still inside this disposable context.
        blank = client.call("Target.createTarget", {
            "url": "about:blank", "browserContextId": context, "background": True,
        })["targetId"]
        session = page_secrets.attach(client, blank)
        spec = dict(site=site, entry=entry, html=data.decode("utf-8"))
        return page_secrets.call_with(client, session, client.context_id, LOGIN_TARGET, "prepare", spec)
    finally:
        client.call("Target.disposeBrowserContext", {"browserContextId": context})


def login_proposal(client, args, current, identity=None):
    login = args["login"]
    context = [client._ws_url, args["company"], login["session"], login["entry"], current["signature"]]
    if identity:
        context.extend([identity, current["token"], current["box"], current["inputs"]])
    fingerprint = hashlib.sha256(json.dumps(context, sort_keys=True).encode()).hexdigest()
    return dict(record="login", verdict="confirm", fingerprint=fingerprint,
                opens=identity is None, path=current["path"], button=current["button"])


def login_session(browser, port, args, check_input):
    login = args["login"]
    site, entry = args["site"], login["entry"]
    approved = args.get("proposal")
    require(site.startswith("https://") and args["permission"] in ("preview", "once"))
    require((args["permission"] == "preview") == (approved is None))
    address = urlsplit(entry)
    require(f"https://{address.netloc}" == site and entry == site + address.path)
    require(not address.username and not address.password and re.fullmatch(r"/(?!/)[A-Za-z0-9._~/-]*", address.path))
    require(("values" in login) == bool(approved))
    if approved:
        require(approved["verdict"] == "confirm" and approved["record"] == "login")
        require(approved["expiresAt"] > time.time() * 1000)
    with contextlib.closing(LoginClient(port)) as client:
        target, url = browser.front_tab(port)
        opening = url != entry
        if approved and approved["opens"] != opening:
            raise LoginChanged()
        if opening and not approved:
            current = public_form(client, entry, site)
            require(current)
            check_input(0)
            return dict(ok=True, proposal=login_proposal(client, args, current))
        if opening:
            # The server claim is single-use. Bind the anonymous form to this
            # browser and run, never to the unrelated tab that was in front.
            check_input(max(0, int(time.time() * 1000) - (approved["expiresAt"] - 600_000)))
            target, session, frame = client.open_login(entry)
        else:
            session = page_secrets.attach(client, target)
            frame = page_secrets.main_frame(client, session)
        window = client.call("Browser.getWindowForTarget", {"targetId": target})["windowId"]

        def on_page(operation, **extra):
            current = page_secrets.main_frame(client, session)
            if (browser.front_tab(port) != (target, entry) or current["url"] != entry
                    or current["id"] != frame["id"] or current["loaderId"] != frame["loaderId"]
                    or client.call("Browser.getWindowForTarget", {"targetId": target})["windowId"] != window
                    or current["securityOrigin"] != site):
                raise LoginChanged()
            spec = dict(site=site, entry=entry, session=login["session"], **extra)
            return page_secrets.call_with(client, session, client.context_id, LOGIN_TARGET, operation, spec)

        current = on_page("inspect" if approved and not opening else "prepare")
        if approved and not current:
            raise LoginChanged()
        require(current)
        check_input(current["age"])
        identity = None if opening else [target, window, frame["loaderId"]]
        proposal = login_proposal(client, args, current, identity)
        if approved and any(approved.get(key) != value for key, value in proposal.items()):
            raise LoginChanged()
        for field in current["inputs"]:
            check_accessibility(client, session, field)
        box = current["box"]
        check_accessibility(client, session, box, current["button"])
        with contextlib.closing(browser.Purchases(port, target)) as purchases:
            require(purchases.click(box, False) is None)
        if not approved:
            return dict(ok=True, proposal=proposal)
        # Disconnect the daemon that records POST bodies before the isolated click.
        browser.AgentBrowser(port).batch([["close"]], timeout=4)
        check_input(0)
        verified = on_page("inspect")
        if not verified or verified["token"] != current["token"]:
            raise LoginChanged()

        def click():
            return on_page("execute", token=current["token"], expiresAt=approved["expiresAt"],
                           values=login["values"])

        if "screen" in login:
            client.screen_site = site
        # The click submits placeholders the browser holds. It and the real values each wait
        # for their own go.
        require(client.submit(session, frame["id"], site + approved["path"], login["values"],
                              approved["expiresAt"], check_input, click))
        check_input(0)
        if "screen" in login:
            client.call("Fetch.disable", session_id=session)
            deadline = time.monotonic() + 6
            while time.monotonic() < deadline:
                check_input(0)
                current = page_secrets.main_frame(client, session)
                if current["loaderId"] != frame["loaderId"]:
                    require(current["securityOrigin"] == site and browser.front_tab(port)[0] == target)
                    world = page_secrets.world_in(client, session, current["id"])
                    if screen_call(client, session, world, "login",
                                   dict(site=site, screen=login["screen"])) is True:
                        break
                time.sleep(0.05)
            else:
                raise TimeoutError("Remote desktop unavailable")
        return dict(ok=True, completed=1, verified=True)


def screen_call(client, session, world, operation, spec):
    # Wait for the isolated world's Web Crypto digest, never the application's JS.
    return page_secrets.page_value(client.call("Runtime.callFunctionOn", {
        "functionDeclaration": SCREEN_TARGET, "executionContextId": world,
        "arguments": [{"value": operation}, {"value": spec}],
        "awaitPromise": True, "returnByValue": True,
    }, session_id=session))


def screen_step(browser, port, args, check_input):
    target, url = browser.front_tab(port)
    with contextlib.closing(page_secrets.connect(port)) as client:
        session = page_secrets.attach(client, target)
        frame = page_secrets.main_frame(client, session)
        require(frame["url"] == url and frame["securityOrigin"] == args["site"])

        def call(operation, checked=False):
            if not checked:
                require(browser.front_tab(port) == (target, url))
            return screen_call(client, session, client.context_id, operation, args)

        check_input(call("age"))
        if args["permission"] == "preview":
            fingerprint = call("preview")
            require(fingerprint)
            return dict(ok=True, proposal=dict(record="canvas", verdict="confirm", fingerprint=fingerprint))
        require(args["permission"] == "once" and args["proposal"]["verdict"] == "confirm")
        require(args["proposal"]["record"] == "canvas")
        if args["screen"].get("gesture"):
            # The page reviews its pixels first, so nothing waits between the go and the event.
            require(call("ready") is True)
            require(browser.front_tab(port) == (target, url))
            with check_input.pressing():
                result = call("execute", checked=True)
        else:
            result = call("execute")
        check_input(0)
        require(result and browser.front_tab(port) == (target, url))
        if result.get("changed"):
            return dict(ok=False, stopped=True, uncertain=True, error="freefall_pixels_changed")
        if "frames" in result:
            return dict(ok=True, verified=True, completed=0, navigationFrames=result["frames"])
        return dict(ok=True, verified=True, completed=int(result["done"]))


def navigation_step(page, args, identity, check_input, on_page, client, session, checks):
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
    checks()
    with check_input.pressing():
        require(on_page("press", checked=True, navigation=nav, token=before["pending"]["token"],
                        expiresAt=approved["expiresAt"]) is True)
    check_input(0)
    require(on_page("arm", navigation=nav) is True)
    return dict(ok=True, completed=1, verified=True)


def run_session(browser, port, args, gate):
    if "screen" in args:
        with guarded_input(gate) as check_input:
            return screen_step(browser, port, args, check_input)
    if "login" in args:
        with guarded_input(gate) as check_input:
            return login_session(browser, port, args, check_input)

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
        check_input = stack.enter_context(guarded_input(gate))
        page = browser.PageBrowser(port, target, browser.AgentBrowser(port))
        stack.callback(page.close)
        navigation = "navigation" in args
        if not navigation:
            check_control(page, ref, label)
        client = page_secrets.connect(port)
        stack.callback(client.close)
        session = page_secrets.attach(client, target)
        frame = page_secrets.main_frame(client, session)
        window = client.call("Browser.getWindowForTarget", {"targetId": target})["windowId"]
        require(frame["url"] == url and frame["securityOrigin"] == args["site"])

        def checks():
            require(browser.front_tab(port) == (target, url))
            current = page_secrets.main_frame(client, session)
            require((current["id"], current["loaderId"]) == (frame["id"], frame["loaderId"]))
            require(client.call("Browser.getWindowForTarget", {"targetId": target})["windowId"] == window)

        def on_page(operation, checked=False, **extra):
            # A press is checked before its go, so nothing but the event follows the go.
            if not checked:
                checks()
            spec = dict(site=args["site"], company=args["company"], label=label, **extra)
            return page_secrets.call_with(client, session, client.context_id,
                                          NAVIGATION_TARGET if navigation else RECORD_TARGET, operation, spec)

        if navigation:
            return navigation_step(page, args, [target, url, window, frame["loaderId"]], check_input,
                                   on_page, client, session, checks)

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
            checks()
            with check_input.pressing():
                require(on_page("press", checked=True, token=before["token"],
                                expiresAt=approved["expiresAt"]) is True)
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


def run(browser, raw, gate=None):
    preview = False
    try:
        args = json.loads(raw)
        preview = args["permission"] == "preview"
        result = run_session(browser, browser.cdp_port(), args, gate or Gate().start())
    except LoginChanged:
        result = dict(ok=False, completed=0, uncertain=False, error="freefall_login_changed")
    except Exception:
        # Never suggest a raw click, disclose page contents or retry an interrupted action.
        result = dict(ok=False, stopped=True, uncertain=not preview, error="freefall_stopped")
    print(json.dumps(result))
    return 0
