"""Pilot's own hands on the managed page: see it, read what a gesture would land on, do one gesture.

Nothing here decides whether a gesture is harmless. It reports what is really there, and performs
one gesture only while the page still is what was reported. Pictures leave with secret fields
already covered, and typed text is never logged or returned.
"""
import contextlib
import hashlib
import json
import time
from pathlib import Path
from urllib.parse import urlsplit

import page_secrets

PAGE = (Path(__file__).resolve().parent / "pilot.js").read_text(encoding="utf-8")

# Room for the tree of a large page. Past it the step stops instead of guessing.
page_secrets.MAX_FRAME_BYTES = 32 * 1024 * 1024
MAX_CLOSED = 200

KEYS = {
    "enter": ("Enter", 13, "\r"),
    "space": (" ", 32, " "),
    "tab": ("Tab", 9, None),
    "escape": ("Escape", 27, None),
    "backspace": ("Backspace", 8, None),
    "delete": ("Delete", 46, None),
    "up": ("ArrowUp", 38, None),
    "down": ("ArrowDown", 40, None),
    "left": ("ArrowLeft", 37, None),
    "right": ("ArrowRight", 39, None),
    "home": ("Home", 36, None),
    "end": ("End", 35, None),
    "pageup": ("PageUp", 33, None),
    "pagedown": ("PageDown", 34, None),
    "shift+tab": ("Tab", 9, None),
    "control+a": ("a", 65, None),
}


class Changed(Exception):
    """The page is no longer what was read. Nothing reached it."""


class NoPage(Exception):
    """The person's browser shows no web page Pilot can work on. Nothing was done."""


class Dialog(Exception):
    """The page opened a question of its own. It is left for the person."""


class PilotClient(page_secrets.CdpClient):
    def _handle_event(self, message):
        if message.get("method") == "Page.javascriptDialogOpening":
            raise Dialog()
        super()._handle_event(message)


class PilotPage:
    def __init__(self, browser, port):
        self.browser, self.port = browser, port
        self.target, self.url = browser.front_tab(port)
        address = urlsplit(self.url)
        if address.scheme not in ("http", "https") or not address.hostname or "@" in address.netloc:
            raise NoPage()
        self.client = PilotClient(page_secrets.discover_ws_url(port))
        self.client.connect()
        try:
            self.session = page_secrets.attach(self.client, self.target)
            frame = page_secrets.main_frame(self.client, self.session)
            self.frame, self.loader = frame["id"], frame["loaderId"]
            self.window = self.client.call(
                "Browser.getWindowForTarget", {"targetId": self.target})["windowId"]
            if frame["url"] + frame.get("urlFragment", "") != self.url:
                raise Changed()
            self.mark_closed()
        except BaseException:
            self.client.close()
            raise

    def close(self):
        self.client.close()

    def cdp(self, method, params=None):
        return self.client.call(method, params, session_id=self.session, timeout_s=6)

    def mark_closed(self):
        """Tell the reader which elements hide their content from every script: only Chromium knows."""
        found = []
        rest = [self.cdp("DOM.getDocument", {"depth": -1, "pierce": True})["root"]]
        while rest:
            node = rest.pop()
            roots = node.get("shadowRoots", [])
            if any(root.get("shadowRootType") == "closed" for root in roots):
                found.append(node["backendNodeId"])
                continue
            rest += [*node.get("children", []), *roots]
            if "contentDocument" in node:
                rest.append(node["contentDocument"])
        if len(found) > MAX_CLOSED:
            raise ValueError("Too many closed parts")
        for number in found:
            node = self.cdp("DOM.resolveNode", {
                "backendNodeId": number, "executionContextId": self.client.context_id})["object"]
            page_secrets.page_value(self.cdp("Runtime.callFunctionOn", {
                "functionDeclaration": PAGE, "executionContextId": self.client.context_id,
                "arguments": [{"value": "closed"}, {"objectId": node["objectId"]}],
                "awaitPromise": True, "returnByValue": True}))

    def same_place(self):
        """Still the same window, tab, address and document."""
        frame = page_secrets.main_frame(self.client, self.session)
        window = self.client.call("Browser.getWindowForTarget", {"targetId": self.target})["windowId"]
        if (self.browser.front_tab(self.port) != (self.target, self.url)
                or (frame["id"], frame["loaderId"]) != (self.frame, self.loader) or window != self.window):
            raise Changed()

    def ask(self, operation, value=True, **spec):
        result = self.cdp("Runtime.callFunctionOn", {
            "functionDeclaration": PAGE, "executionContextId": self.client.context_id,
            "arguments": [{"value": operation}, {"value": spec}],
            "awaitPromise": True, "returnByValue": value,
        })
        return page_secrets.page_value(result) if value else result

    def shot(self):
        return self.cdp("Page.captureScreenshot", {"format": "jpeg", "quality": 85})["data"]

    def picture(self, operation, **spec):
        """A picture is good only if everything it must hide stayed where it was."""
        for _ in range(4):
            covers = self.ask("covers")
            if covers["zoom"] != 1:
                raise NoPage()
            found = self.ask(operation, covers=covers, data=self.shot(), **spec)
            if found:
                return found
            time.sleep(0.1)
        raise Changed()

    def element(self, operation, gesture):
        """The element behind an answer, as Chromium's own node."""
        found = self.ask(operation, value=False, gesture=gesture)
        page_secrets.page_value(found)
        handle = found["result"].get("objectId")
        if not handle:
            return None
        return self.cdp("DOM.describeNode", {"objectId": handle})["node"]["backendNodeId"]

    def elsewhere(self, gesture):
        """Whether Chromium's own look under the point finds another element than the reader did."""
        if gesture["kind"] not in ("click", "scroll"):
            return False
        try:
            hit = self.cdp("DOM.getNodeForLocation", {"x": gesture["x"], "y": gesture["y"]})
        except RuntimeError:
            return True
        node = self.cdp("DOM.describeNode", {"backendNodeId": hit["backendNodeId"]})["node"]
        # Text a style adds has no element of its own: the one it belongs to was read.
        return not node.get("pseudoType") and hit["backendNodeId"] != self.element("hit", gesture)

    def read(self, gesture):
        """What is really under the gesture, and a seal that changes if any of it does."""
        self.same_place()
        found = self.ask("read", gesture=gesture)
        facts = found["facts"]
        if facts["role"] not in ("frame", "none", "page"):
            if self.elsewhere(gesture):
                facts = dict(role="frame", words=[], text="")
            else:
                # The name a screen reader would say includes words that only a style adds.
                node = self.element("node", gesture)
                tree = self.cdp("Accessibility.getPartialAXTree",
                                {"backendNodeId": node, "fetchRelatives": False})["nodes"]
                spoken = " ".join(str(tree[0].get("name", {}).get("value") or "").split())[:400] if tree else ""
                if spoken and spoken not in facts["words"]:
                    facts = dict(facts, words=[*facts["words"], spoken])
                if gesture["kind"] == "click" and facts["role"] != "field":
                    with contextlib.closing(self.browser.Purchases(self.port, self.target)) as purchases:
                        point = dict(x=gesture["x"], y=gesture["y"], width=0, height=0)
                        if purchases.click(point, True) is not None:
                            facts = dict(facts, purchase=True)
        self.same_place()
        seal = hashlib.sha256(json.dumps(
            [self.target, self.window, self.url, self.frame, self.loader, gesture, facts, found],
            sort_keys=True).encode()).hexdigest()
        return facts, found, seal

    def pin(self, found):
        """The look and the words of the page the person is asked about."""
        framed = found["facts"]["role"] in ("frame", "drawn", "none", "other") or not found["facts"]["words"]
        crop = self.picture("crop", box=None if framed else found["box"])
        return hashlib.sha256(json.dumps([crop, self.ask("text")]).encode()).hexdigest()

    # ---------------------------------------------------------------------------- the gestures
    def click(self, gesture):
        point = dict(x=gesture["x"], y=gesture["y"])
        self.cdp("Input.dispatchMouseEvent", dict(point, type="mouseMoved"))
        for kind, buttons in (("mousePressed", 1), ("mouseReleased", 0)):
            self.cdp("Input.dispatchMouseEvent",
                     dict(point, type=kind, button="left", buttons=buttons, clickCount=1))

    def press(self, gesture):
        key, code, text = KEYS[gesture["key"]]
        event = dict(key=key, windowsVirtualKeyCode=code,
                     code="Space" if key == " " else "KeyA" if key == "a" else key)
        if gesture["key"] == "shift+tab":
            event["modifiers"] = 8
        if gesture["key"] == "control+a":
            event.update(modifiers=2, commands=["selectAll"])
        if text:
            event["text"] = text
        page_secrets.press_key(self.client, self.session, event)

    def scroll(self, gesture):
        self.cdp("Input.dispatchMouseEvent", dict(
            type="mouseWheel", x=gesture["x"], y=gesture["y"], deltaX=gesture["dx"], deltaY=gesture["dy"]))

    def type(self, gesture):
        self.cdp("Input.insertText", {"text": gesture["text"]})

    def outcome(self, kind):
        """What of the gesture reached the page: all, part or nothing of it."""
        try:
            seen = self.ask("disarm")
        except (RuntimeError, TimeoutError):
            frame = page_secrets.main_frame(self.client, self.session)
            # The page left because of the gesture: only an accepted one can do that.
            if frame["loaderId"] != self.loader:
                return "done"
            raise
        if kind == "scroll":
            return "done"
        if seen is None:
            return "part"
        passed, blocked = seen["passed"], seen["blocked"]
        last = {"click": "click", "press": "keydown", "type": "beforeinput"}[kind]
        if last in passed and (not blocked or kind == "press" and blocked == "keyup"):
            return "done"
        if blocked and not [name for name in passed if name != "pointerdown"]:
            return "none"
        return "part"


def capture(page, args, check_input):
    page.same_place()
    view = page.picture("view", edge=args["edge"])
    page.same_place()
    return dict(ok=True, view=dict(view, site=urlsplit(page.url).netloc[:200]))


def check(page, args, check_input):
    gesture = args["gesture"]
    if args.get("revision") is not None and not page.ask(
            "same", gesture=gesture, revision=args["revision"], data=page.shot()):
        raise Changed()
    facts, found, seal = page.read(gesture)
    return dict(ok=True, target=dict(
        facts=facts, seal=seal, site=urlsplit(page.url).netloc[:200],
        **(dict(pin=page.pin(found)) if args.get("pin") else {})))


def act(page, args, check_input):
    gesture = args["gesture"]
    facts, found, seal = page.read(gesture)
    if seal != args["seal"]:
        raise Changed()
    if facts.get("secret"):
        # The server never asks for this. It is refused here as well.
        raise ValueError("Secret field")
    if args.get("pin"):
        if page.pin(found) != args["pin"]:
            raise Changed()
    elif not page.ask("same", gesture=gesture, revision=args["revision"], data=page.shot()):
        raise Changed()
    kind = gesture["kind"]
    if kind == "click" and facts["role"] == "select":
        # The list itself would open in a window no picture shows: the arrows choose instead.
        check_input(0)
        return dict(ok=True, done="done" if page.ask("focus", gesture=gesture) else "part")
    framed = facts["role"] == "frame"
    if not framed and not page.ask(
            "arm", gesture=gesture, submits=args["submits"],
            seen=[found["facts"], found["box"]]):
        raise Changed()
    page.same_place()
    check_input(0)
    if time.time() * 1000 >= args["expiresAt"]:
        raise ValueError("Too late")
    args["started"] = True
    getattr(page, kind)(gesture)
    # Another site's frame hears the press by itself: nothing can be read back from it.
    done = "done" if framed else page.outcome(kind)
    if done == "none":
        args["started"] = False
        raise Changed()
    return dict(ok=True, done=done)


def open_page(browser, port, args, check_input):
    """Bring the page the person approved with the job to the front tab."""
    browser.check_url(args["url"])
    target, url = browser.front_tab(port)
    if url == args["url"]:
        return dict(ok=True)
    with contextlib.closing(PilotClient(page_secrets.discover_ws_url(port))) as client:
        client.connect()
        session = page_secrets.attach(client, target)
        check_input(0)
        args["started"] = True
        found = client.call("Page.navigate", {"url": args["url"]}, session_id=session, timeout_s=15)
        if found.get("errorText"):
            return dict(ok=False, error="freefall_no_page")
    return dict(ok=True)


OPERATIONS = dict(capture=capture, check=check, act=act)


def step(browser, port, args, check_input):
    """One operation, and the time it ended: the next one asks that nobody touched the screen since."""
    since = args.get("since")
    try:
        check_input(0 if since is None else max(0, int(time.time() * 1000) - since))
        if args["op"] == "open":
            result = open_page(browser, port, args, check_input)
        else:
            with contextlib.closing(PilotPage(browser, port)) as page:
                result = OPERATIONS[args["op"]](page, args, check_input)
        check_input(0)
        return dict(result, clock=int(time.time() * 1000))
    except Changed:
        return dict(ok=False, error="freefall_page_changed", clock=int(time.time() * 1000))
    except NoPage:
        return dict(ok=False, error="freefall_no_page", clock=int(time.time() * 1000))
    except Dialog:
        return dict(ok=False, stopped=True, uncertain=bool(args.get("started")), error="freefall_page_asks")
