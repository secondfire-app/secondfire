"""Pilot's own hands on the managed page: see it, read what a gesture would land on, do one gesture.

Nothing here decides whether a gesture is harmless. It reports what is really there, and performs
one gesture only while the page still is what was reported. Pictures leave with secret fields
already covered, and typed text is never logged or returned.
"""
import base64
import concurrent.futures
import contextlib
import hashlib
import json
import secrets
import time
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlsplit

import page_secrets
import pilot_kept
from pilot_client import Changed, Dialog, Leaving, PilotClient, Stopped, Unwatched, approved, origin
from pilot_draft import Draft, fits
from pilot_end import LEAVES_S, QUIET_S
from pilot_hand import cookies, place
from pilot_own import Own
from pilot_send import Login, Repeats

PAGE = "async function (...args) {{\n{}\n{}\nreturn _pilot(...args);\n}}".format(
    *((Path(__file__).resolve().parent / name).read_text(encoding="utf-8") for name in ("pilot_draft.js", "pilot.js")))

# Room for the tree of a large page. Past it the step stops instead of guessing.
page_secrets.MAX_FRAME_BYTES = 32 * 1024 * 1024
MAX_CLOSED = 200
MAX_UNSEEN = 60
MAX_LOOKS = 12
# How long a page that is opened again may take to be the one it was.
REOPEN_S = 8
# How long the site of the job may take to answer, its page to be all there, and an empty one to show something.
ANSWERS_S, LOADS_S, EMPTY_S = 12, 8, 2
# And how long the page that the browser begins with may take to go.
BLANK_S = 3
# What Chromium says when it found nobody to ask for a page. After anything else the site may have heard of it.
NEVER_ASKED = {f"net::ERR_{why}" for why in (
    "NAME_NOT_RESOLVED", "CONNECTION_REFUSED", "ADDRESS_UNREACHABLE", "ADDRESS_INVALID", "INTERNET_DISCONNECTED", "NETWORK_ACCESS_DENIED",
    "UNSAFE_PORT", "BLOCKED_BY_CLIENT", "PROXY_CONNECTION_FAILED", "CERT_AUTHORITY_INVALID", "CERT_COMMON_NAME_INVALID", "CERT_DATE_INVALID")}
# What another site's frame says, for a comparison that never leaves this computer.
WORDS = """[document.documentElement?.innerText,
 ...Array.from(document.querySelectorAll('input,textarea,select'), (field) => field.value)]"""
# The same for a page that was opened again. Until such a frame is drawn, Chromium counts its scripts as words.
UNDRAWN = WORDS.replace("document.documentElement?.innerText", """(() => {
  const all = document.createTreeWalker(document, NodeFilter.SHOW_TEXT), said = [];
  while (all.nextNode()) if (!all.currentNode.parentElement?.closest('script,style')) said.push(all.currentNode.data);
  return said.join('') })()""")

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
# What a press can send a message with. Ticking a box or opening a list is not that.
SENDERS = ("button", "link", "menuitem", "drawn", "none", "other")


class NoPage(Exception):
    """The person's browser shows no web page Pilot can work on. Nothing was done."""


class OtherWindow(Exception):
    """Something else than the bot's browser is in front on the screen."""


class Elsewhere(Exception):
    """The browser shows a site nobody said yes to. Nothing of it was read."""


def front_site(browser, port):
    """The tab in front, its address and its site, which is all that is known of it before a yes."""
    target, url = browser.front_tab(port)
    address = urlsplit(url)
    if address.scheme not in ("http", "https") or not address.hostname or "@" in address.netloc:
        raise NoPage()
    return target, url, origin(url)


class PilotPage:
    """`gate`: this look is part of a gesture, on the connection that holds what the browser sends."""

    def __init__(self, browser, port, sites, gate=None, known=()):
        self.browser, self.port, self.sites, self.armed, self.gate = browser, port, sites, False, gate
        self.known = gate.secrets if gate else set(known)
        self.target, self.url, self.site = front_site(browser, port)
        if not approved(self.site, sites):
            raise Elsewhere(self.site)
        if gate and gate.at.get(self.target) in gate.dialogs:
            raise Dialog()
        self.session, self.client = None, gate.client if gate else PilotClient(page_secrets.discover_ws_url(port))
        if not gate:
            self.client.connect()
        try:
            self.session = page_secrets.attach(self.client, self.target)
            frame = page_secrets.main_frame(self.client, self.session)
            self.frame, self.loader = frame["id"], frame["loaderId"]
            self.window = self.client.call(
                "Browser.getWindowForTarget", {"targetId": self.target})["windowId"]
            if frame["url"] + frame.get("urlFragment", "") != self.url:
                raise Changed()
            # A page the browser gives no site, whatever its address says, is nobody's to approve.
            if frame.get("securityOrigin") != self.site:
                raise NoPage()
            self.mark_closed()
        except BaseException:
            self.close()
            raise

    def close(self):
        if not self.gate:
            self.client.close()
        elif self.session:
            with contextlib.suppress(RuntimeError, TimeoutError, Stopped):
                self.client.call("Target.detachFromTarget", {"sessionId": self.session})

    def meanwhile(self, work):
        """What asks the page on a connection of its own. The page may need this one to go on."""
        if not self.gate:
            return work()
        with concurrent.futures.ThreadPoolExecutor(1) as beside:
            job = beside.submit(work)
            while not job.done():
                self.gate.turn(0.01)
            return job.result()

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

    @contextlib.contextmanager
    def reading(self):
        """A page that waits for a yes to go to the next one answers nothing until then, so nobody waits for it."""
        if self.gate and self.gate.leaves(self.target):
            raise Leaving()
        self.client.reads = self.target
        try:
            yield
        finally:
            self.client.reads = None

    def ask(self, operation, value=True, **spec):
        with self.reading():
            result = self.cdp("Runtime.callFunctionOn", {
                "functionDeclaration": PAGE, "executionContextId": self.client.context_id,
                "arguments": [{"value": operation}, {"value": spec}],
                "awaitPromise": True, "returnByValue": value,
            })
        return page_secrets.page_value(result) if value else result

    def shot(self):
        return self.cdp("Page.captureScreenshot", {"format": "jpeg", "quality": 85})["data"]

    def hide(self):
        """What this page writes of how a site knows the browser. No picture shows it, as no text tells it."""
        self.known |= pilot_kept.now(self.client)
        return pilot_kept.said(self.ask("words"), self.known)

    def coverable(self):
        """Nothing that has to be hidden is where it cannot be covered. Otherwise there is no picture at all."""
        if pilot_kept.styled(self.client, self.session, self.known):
            raise NoPage()

    def picture(self, operation, **spec):
        """A picture is good only if everything it must hide stayed where it was."""
        for _ in range(4):
            hide = self.hide()
            self.coverable()
            covers = self.ask("covers", hide=hide)
            if covers["zoom"] != 1:
                raise NoPage()
            found = self.ask(operation, covers=covers, data=self.shot(), hide=hide, **spec)
            if found and self.hide() == hide:
                self.coverable()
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
        # Chromium counts from the top of the page, a gesture from the top of what is shown.
        shown = self.cdp("Page.getLayoutMetrics")["cssLayoutViewport"]
        try:
            hit = self.cdp("DOM.getNodeForLocation", {
                "x": gesture["x"] + shown["pageX"], "y": gesture["y"] + shown["pageY"]})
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
                    if self.meanwhile(lambda: self.purchase(gesture)):
                        facts = dict(facts, purchase=True)
        self.same_place()
        seal = hashlib.sha256(json.dumps(
            [self.target, self.window, self.url, self.frame, self.loader, gesture, facts, found],
            sort_keys=True).encode()).hexdigest()
        return facts, found, seal

    def purchase(self, gesture):
        with contextlib.closing(self.browser.Purchases(self.port, self.target)) as purchases:
            point = dict(x=gesture["x"], y=gesture["y"], width=0, height=0)
            return purchases.click(point, True) is not None

    def pin(self, facts, found):
        """The look and the words of the page the person is asked about, other sites' parts included."""
        framed = facts["role"] in ("frame", "drawn", "none", "other") or not facts["words"]
        # What no script can read into is compared as it looks, wherever it is in view.
        places = [None] if framed else [found["box"], *self.ask("covers")["boxes"]]
        looks = [self.picture("crop", box=box) for box in (places if len(places) <= MAX_LOOKS else [None])]
        return hashlib.sha256(json.dumps([looks, self.ask("text"), self.others()]).encode()).hexdigest()

    def likeness(self, gesture, facts, found):
        """What must be the same when the page was opened again since: the control, where it is, and all the words.
        Its picture and the numbers Chromium gives to its parts are new ones then. None when a frame cannot be read:
        nobody could tell that it is the same one."""
        stays = {key: value for key, value in found.items() if key not in ("node", "behind")}
        try:
            words = [self.ask("text"), self.frames()]
        except (RuntimeError, TimeoutError):
            return None
        return hashlib.sha256(json.dumps([self.url, gesture, facts, stays, words], sort_keys=True).encode()).hexdigest()

    def frames(self):
        """Every frame: its address without what follows the question mark, where it is, and its words."""
        there, told = page_secrets.all_frames(self.client, self.session, complete=True), []
        homes = {frame: session for session, frame, _ in there}
        for session, frame, parent in there:
            place = None
            if parent:
                owner = self.client.call("DOM.getFrameOwner", {"frameId": frame}, session_id=homes[parent])["backendNodeId"]
                # One that is not drawn has no place.
                with contextlib.suppress(RuntimeError):
                    box = self.client.call("DOM.getBoxModel", {"backendNodeId": owner}, session_id=homes[parent])["model"]
                    place = [round(one) for one in box["border"]]
            told.append(json.dumps([place, self.words(session, frame, f"[location.origin + location.pathname, {UNDRAWN}]")]))
        return sorted(told)

    def words(self, session, frame, words):
        world = self.client.call("Page.createIsolatedWorld", dict(
            frameId=frame, worldName="secondfire-pilot-words"), session_id=session)["executionContextId"]
        return page_secrets.eval_json(self.client, session, words, context_id=world)

    def others(self):
        """The words in the frames of other sites, those below the edge of the picture included."""
        said = []
        for session, frame, _ in sorted(page_secrets.all_frames(self.client, self.session), key=lambda one: one[1]):
            with contextlib.suppress(RuntimeError):
                said.append([frame, self.words(session, frame, WORDS)])
        return said

    def draft(self, gesture, facts):
        """What this press could send, as (what the card shows, what compares the request with it)."""
        enters = gesture["kind"] == "press" and gesture["key"] == "enter"
        bare = not enters and (gesture["kind"] != "click" or facts["role"] not in SENDERS)
        found, files = self.ask("draft", gesture=gesture, bare=bare), {}
        if found.get("long"):
            return dict(long=True), None
        for at, field in enumerate(found["fields"]):
            if "data" in field:
                files[at] = base64.b64decode(field.pop("data"))
                field["hash"] = hashlib.sha256(files[at]).hexdigest()
        draft = Draft(found, files)
        shown = dict(title=found["title"], unseen=draft.unseen,
                     fields=[{key: value for key, value in field.items() if key not in ("html", "mime")} for field in found["fields"]])
        if len(shown["unseen"]) > MAX_UNSEEN or not all(map(fits, shown["unseen"])):
            return dict(long=True), None
        # Where and how it is sent, and every value that stays here, count as well.
        seal = hashlib.sha256(json.dumps([shown, found], sort_keys=True).encode()).hexdigest()
        draft.card = dict(shown, seal=seal)
        # With nothing to read there is no card yet for what it sends.
        return None if draft.bare else draft.card, draft

    # ---------------------------------------------------------------------------- the gestures
    def click(self, gesture):
        point = dict(x=gesture["x"], y=gesture["y"])
        self.cdp("Input.dispatchMouseEvent", dict(point, type="mouseMoved"))
        # A page may show something else as soon as the pointer is there. The next event is the press.
        if self.armed and not self.ask("still"):
            self.ask("disarm")
            raise Changed()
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

    def outcome(self, kind, gate):
        """What of the gesture reached the page: all, part or nothing of it."""
        try:
            seen = self.ask("disarm")
        except Leaving:
            # Its form is there, waiting: only a press that was accepted sends one.
            return "done"
        except (RuntimeError, TimeoutError):
            # A page about to be replaced may not answer until the next one is there.
            if self.moved_on(gate):
                return "done"
            raise
        if kind == "scroll":
            return "done"
        if seen is None:
            # The next page may have answered in its place, and that one saw no gesture.
            return "done" if self.moved_on(gate) else "part"
        passed, blocked = seen["passed"], seen["blocked"]
        if blocked == "submit":
            gate.held.append(seen["sends"])
            return "done"
        last = {"click": "click", "press": "keydown", "type": "beforeinput"}[kind]
        if last in passed and (not blocked or kind == "press" and blocked == "keyup"):
            return "done"
        if blocked and not [name for name in passed if name != "pointerdown"]:
            return "none"
        return "part"

    def moved_on(self, gate):
        """Whether the page left because of the gesture: only an accepted one can do that."""
        gate.settle()
        try:
            with self.reading():
                frame = page_secrets.main_frame(self.client, self.session)
        except Leaving:
            # A form waits for a yes, of this page or of the next one that is there already.
            return True
        return frame["loaderId"] != self.loader

    def undo(self, before):
        """Take back what was written, when saving it is what was held back. False when it stays."""
        if before is None or self.ask("holds") == before:
            return True
        page_secrets.press_key(self.client, self.session, dict(
            key="z", code="KeyZ", windowsVirtualKeyCode=90, modifiers=2, commands=["undo"]))
        return self.ask("holds") == before


def capture(page, args, check_input):
    page.same_place()
    view = page.picture("view", edge=args["edge"])
    page.same_place()
    return dict(ok=True, view=dict(view, site=page.site[:200]))


def check(page, args, check_input):
    gesture = args["gesture"]
    if args.get("revision") is not None and not page.ask(
            "same", gesture=gesture, revision=args["revision"], hide=page.hide(), data=page.shot()):
        raise Changed()
    facts, found, seal = page.read(gesture)
    login = None
    if args.get("login"):
        # The button that signs in, as it is before anything is written. Nothing when there is none.
        button = page.site.startswith("https://") and page.ask("login", gesture=gesture)
        if not button:
            return dict(ok=True)
        gesture = login = dict(button, kind="click")
        facts, found, seal = page.read(gesture)
        if facts["role"] != "button" or facts.get("purchase") or facts.get("leads") or facts.get("secret"):
            return dict(ok=True)
    target = dict(facts=facts, seal=seal, site=page.site[:200])
    if args.get("pin"):
        draft, _ = (None, None) if login else page.draft(gesture, facts)
        target.update(pin=page.pin(facts, found), **(dict(draft=draft) if draft else {}))
    return dict(ok=True, target=target, **(dict(login=login) if login else {}))


def act(page, args, check_input):
    gesture = args["gesture"]
    facts, found, seal = page.read(gesture)
    likeness = page.likeness(gesture, facts, found)
    if likeness != args["pin"] if args.get("reopen") else seal != args["seal"]:
        raise Changed()
    if facts.get("secret"):
        # The server never asks for this. It is refused here as well.
        raise ValueError("Secret field")
    if args.get("pin"):
        if not args.get("reopen") and page.pin(facts, found) != args["pin"]:
            raise Changed()
    elif not page.ask("same", gesture=gesture, revision=args["revision"], hide=page.hide(), data=page.shot()):
        raise Changed()
    yes, talks = bool(args.get("pin")), bool(args.get("line"))
    draft, wire = page.draft(gesture, facts)
    # The card and the page must agree on whether there is a draft, and on every word of it.
    if yes and ((draft or {}).get("seal") != args.get("draft") or not wire or draft and talks):
        raise Changed()
    with page.gate.gesture(page, yes=yes, submits=args["submits"], leads=args.get("leads"), link=found["opens"],
                           wire=wire if yes else None, clear=clearance(args, check_input), draft=wire, talks=talks, own=own(args),
                           follows=gesture["kind"] == "click" and not yes) as gate:
        if gate.lines.keeps and not talks and not (yes and draft):
            # Nothing could be seen of what this gesture says there, so a person is asked first.
            return dict(ok=True, done="asked", site=page.site[:200], line=True)
        done = perform(page, args, check_input, facts, found, gate)
        gate.settle()
        # Nothing of a page that moved on to another site is asked here: the next look tells.
        if yes and not wire.found and not talks and not gate.held and not gate.hand and page.site in gate.aside:
            # The site tried something, and none of it was the message.
            gate.held.append(page.site)
        told = gate.outcome(done)
        if told["done"] != "held":
            return told
        if gate.hand:
            return dict(told, site=gate.hand.site[:200], hand=in_hand(page, gate.hand))
        if gate.stopped and gate.lines.held == len(gate.held):
            # There is nothing to keep of it. After a yes the page is opened again, to press once more.
            again = dict(pin=likeness, reopen=address_seal(page.url)) if likeness else {}
            to = next((site for site in gate.held if not approved(site, [page.site])), page.site)
            gate.close_opened()
            return dict(told, stays=True, line=True, site=to[:200], **again)
        if gate.stopped:
            return dict(told, stays=True, site=gate.held[0][:200])
        gate.close_opened()
        undone = page.undo(gate.before)
        # Taking it back is one more change the page may want to save.
        gate.settle()
        told = gate.outcome("held", sure=undone)
        return told if told["done"] == "part" else dict(told, site=gate.held[0][:200], **(dict(stays=True) if gate.stopped else {}))


def in_hand(page, hand):
    """What the card needs of the request that waits, and what must still be true when a yes comes."""
    hand.page = SimpleNamespace(**{name: getattr(page, name) for name in ("target", "frame", "loader", "url", "site", "sites")})
    # What is in front: this page, or the tab that its form goes to.
    hand.front = page.browser.front_tab(page.port)
    hand.place = place(page.client, page.session)
    hand.cookies = cookies(page.client, page.session, hand.url, hand.salt)
    return dict(name=hand.name, draft=hand.card, adds=hand.adds, expiresAt=int(hand.expires * 1000))


def own(args, *more):
    """What of this job a page may not pass on. `more`: what only this step knows."""
    told, gesture = args.get("own") or {}, args.get("gesture") or {}
    return Own([*told.get("wrote", ()), *([gesture["text"]] if gesture.get("kind") == "type" else [])], [*told.get("shown", ()), *more])


def address_seal(url):
    return hashlib.sha256(url.encode()).hexdigest()


def reopen(browser, port, args, check_input, gate):
    """The page anew, as Chromium itself remembers it, once it is again what the person read about: what it could
    not say it would say again. As it opens it may talk on its connections, and send nothing else."""
    target, url, site = front_site(browser, port)
    if address_seal(url) != args["reopen"] or not approved(site, args["sites"]):
        raise Changed()
    session = gate.at.get(target)
    clearance(args, check_input)()
    entry, there = place(gate.client, session)
    if there != url:
        raise Changed()
    gate.client.call("Page.navigate", {"url": "about:blank"}, session_id=session)
    with gate.opening(target, url):
        end, opened = time.monotonic() + REOPEN_S, False
        while time.monotonic() < end:
            if not opened:
                # Refused as long as the empty page is not there yet.
                with contextlib.suppress(RuntimeError):
                    gate.client.call("Page.navigateToHistoryEntry", {"entryId": entry}, session_id=session)
                    opened = True
                gate.turn(0.02)
                continue
            with contextlib.suppress(Changed, NoPage, Elsewhere, RuntimeError), contextlib.closing(
                    PilotPage(browser, port, args["sites"], gate)) as page:
                facts, found, _ = page.read(args["gesture"])
                if page.likeness(args["gesture"], facts, found) == args["pin"]:
                    return
            gate.turn(0.2)
    raise Changed()


def leave_start(gate, target, session):
    """The page that a browser begins with sends things to its maker. It goes before the hold starts, so what it sent
    until then is not of the job. All that is sent from then on is, whoever it is from. While it is still there no
    address is asked for."""
    end = time.monotonic() + BLANK_S
    with contextlib.suppress(TimeoutError):
        gate.client.call("Page.navigate", {"url": "about:blank"}, session_id=session, timeout_s=BLANK_S)
    while page_secrets.main_frame(gate.client, session)["url"] != "about:blank" or gate.of(target) != {session}:
        if time.monotonic() >= end:
            raise Unwatched()
        gate.turn(0.02)
    gate.decide(all_of_them=True)
    # Its frames do not say that they go.
    gate.ask_again()


def whole(gate, session):
    """The page that is there with all of it, by its loader. None while it loads, or while the next one is on its way."""
    # Between one page and the next there is nothing to ask.
    with contextlib.suppress(RuntimeError, TimeoutError):
        there = page_secrets.main_frame(gate.client, session)["loaderId"]
        state = gate.client.call("Runtime.evaluate", {"expression": "document.readyState"}, session_id=session, timeout_s=1)
        if state["result"].get("value") == "complete" and page_secrets.main_frame(gate.client, session)["loaderId"] == there and not gate.coming:
            return there
    return None


def at_rest(gate, session, end):
    """The page that stayed whole for a moment before the time was over: one that is there may still send the browser on."""
    calm = None
    while time.monotonic() < end:
        gate.turn(0.05)
        there, now = whole(gate, session), time.monotonic()
        if not there or not calm or calm[0] != there:
            calm = there and (there, now)
        # An answer that came too late says nothing of the time before.
        if calm and calm[1] + QUIET_S <= now < end:
            return there
    return None


def first_page(browser, port, args, check_input, gate):
    """The page of the job, in a browser that is empty until then. All of it is held from the very first request on: what
    was stopped while it opened is told with the step."""
    browser.check_url(args["url"])
    target, _ = browser.front_tab(port)
    session, url = gate.at[target], args["url"].partition("#")[0]
    clearance(args, check_input)()
    leave_start(gate, target, session)
    gate.holding = True
    gate.nothing_yet(SimpleNamespace(url=url, sites=args["sites"], loader=None, target=target, frame=None),
                     link=url, own=own(args), follows=True, first=True)
    if args.get("signIn"):
        gate.secrets |= {cookie["value"] for cookie in args["signIn"]["cookies"]}
        pilot_kept.put(gate.client, args["signIn"])
    if args.get("theirs"):
        pilot_kept.hand(gate.client, args["url"], args["theirs"])
        # Known before the site can put another one in its place.
        gate.secrets |= pilot_kept.now(gate.client)
    # From here on the site may have heard of it, whatever goes wrong.
    args["started"] = True
    wrong = gate.client.call("Page.navigate", {"url": args["url"]}, session_id=session, timeout_s=ANSWERS_S).get("errorText")
    if wrong:
        # The address that nobody answered may be the next one: the first site sent the browser there.
        args["started"] = gate.heard or wrong not in NEVER_ASKED
        raise NoPage()
    end = time.monotonic() + LOADS_S
    while True:
        rests = at_rest(gate, session, end)
        try:
            front, _, site = front_site(browser, port)
        except NoPage:
            # While one page gives way to the next there may be none.
            if time.monotonic() >= end:
                raise
            continue
        # One that nobody said yes to is asked about at the next look, which reads nothing of it either.
        known = approved(site, args["sites"])
        empty = known and gate.wanted and stays_empty(browser, port, args, gate)
        # All that is told is of one page: the one that was there, whole and at rest. Another one begins anew.
        same = bool(rests) and front == target and whole(gate, session) == rests
        if same or time.monotonic() >= end:
            break
    stopped = gate.between()
    if stopped.get("leaked"):
        return dict(ok=True, leaked=True, done="done")
    # That took a while too. The tab in front and its page are asked for once more, within the same time.
    try:
        front, _, site = front_site(browser, port)
        known = approved(site, args["sites"])
    except NoPage:
        front = None
    # After the person signed in there is nobody to ask: it is not where they were to.
    if not known and "theirs" in args:
        raise Elsewhere(site)
    rests = same and front == target and whole(gate, session) == rests and time.monotonic() < end
    there = rests and known and page_secrets.main_frame(gate.client, session)
    if there:
        asked = gate.came.get(there["loaderId"], (there["url"],))[0]
        if asked != there["url"] and gate.asks_password(session):
            gate.turned = asked
    # A server of before knows of nothing but what was stopped.
    slow = not rests and args.get("slow")
    # Its server tells whether everybody gets that page.
    given = args.get("entry") and there and gives(gate, session, there, url)
    return dict(ok=True, done="done", **(dict(given=address_seal(url)) if given else {}),
                **(dict(kept=True, opened=True) if stopped or empty or not (rests or slow) else {}),
                **(dict(empty=True) if empty else {}), **(dict(slow=True) if slow else {}))


def stays_empty(browser, port, args, gate):
    """Whether what was stopped left the page with nothing to read and nothing to press. It gets a moment to say so
    itself, or to find another way."""
    end = time.monotonic() + EMPTY_S
    while True:
        # The last look is one that begins when the moment is over, however long the one before took.
        last = time.monotonic() >= end
        with contextlib.suppress(Changed, NoPage, Elsewhere, RuntimeError, TimeoutError), contextlib.closing(
                PilotPage(browser, port, args["sites"], gate)) as page:
            if not page.ask("empty"):
                return False
            if last:
                return True
        if last:
            return False
        gate.turn(0.2)


def send(browser, port, args, check_input, gate):
    """Let out the request in hand, once, if the page and the browser are what they were when the card was made. Only
    the browser is asked: a page that waits to go to the next one answers nothing."""
    hand = gate.hand
    if not hand or not secrets.compare_digest(hand.name, args["hand"]):
        raise Changed()
    page, clear = hand.page, clearance(dict(args, expiresAt=min(args["expiresAt"], hand.expires * 1000)), check_input)

    def stays():
        session = gate.at.get(page.target)
        if (hand.over or not session or browser.front_tab(port) != hand.front or place(gate.client, session) != hand.place
                or hand.cookies != cookies(gate.client, session, hand.url, hand.salt)):
            gate.drop("moved")
            raise Changed()

    if not approved(page.site, args["sites"]):
        raise Elsewhere(page.site)
    stays()
    with gate.gesture(page, yes=True, submits=True, leads=hand.site, wire=hand, clear=clear, own=own(args)) as gate:
        stays()
        clear()
        gate.start()
        args["started"] = True
        if not gate.let_go(hand):
            args["started"] = False
            raise Changed()
        gate.settle()
        return gate.outcome("done")


def clearance(args, check_input):
    """What must still be true at the very moment something leaves."""
    def clear():
        check_input(0)
        if time.time() * 1000 >= args["expiresAt"]:
            raise ValueError("Too late")
    return clear


def gives(gate, session, there, url):
    """Whether the page that is there is this very address, as its site gave it, and asks for no password."""
    _, how, status = gate.came.get(there["loaderId"]) or ("", "", None)
    return there["url"] == url and how == "GET" and status in range(200, 300) and not gate.asks_password(session)


def entered(gate, page):
    """Whether the site surely let the login in: the address of the job, which it had turned away to a page that asks
    for a password, was asked for once more after the login, and its site gave it, with no such field. Nothing less
    says so: a page that only says that something went wrong asks for no password either."""
    if not gate.turned or origin(gate.turned) != page.site:
        return False
    session = gate.at[page.target]
    rests = at_rest(gate, session, time.monotonic() + LEAVES_S)
    there = page_secrets.main_frame(gate.client, session)
    return rests == there["loaderId"] and gives(gate, session, there, gate.turned)


def says_no(gate, page):
    """Whether the page that came of a login says that it did not get in, in the one way that needs no reading: it
    still asks for a password, or marks a field as wrong. Only one that goes on saying so: a site that lets a login
    in may take a moment to leave its form."""
    session, end, said = gate.at[page.target], time.monotonic() + LEAVES_S, False
    while at_rest(gate, session, end):
        said = gate.asks_password(session, wrong=True)
        if not said:
            return False
    return said and bool(whole(gate, session)) and gate.asks_password(session, wrong=True)


def login(page, args, check_input):
    """Sign in with a saved login. The page only ever holds marks: see pilot_send.Login."""
    gesture, clear = args["gesture"], clearance(args, check_input)
    facts, found, seal = page.read(gesture)
    if seal != args["seal"] or page.pin(facts, found) != args["pin"] or page.site != args["site"]:
        raise Changed()
    wire = Login(page.site, page.frame, page.gate.at[page.target], args["values"])
    # It would write down what a form sends.
    page.meanwhile(lambda: page.browser.AgentBrowser(page.port).batch([["close"]], timeout=4))
    # The page only knows the marks. The site may tell it the real ones later.
    ours = own(args, *wire.values.values(), *wire.marks.values(), wire.marks["username"].partition("@")[0])
    with page.gate.gesture(page, yes=True, submits=True, wire=wire, clear=clear, own=ours) as gate:
        try:
            page.same_place()
            clear()
            gate.start()
            for field in ("username", "password"):
                if not page.ask("mark", field=field):
                    raise Changed()
                page.cdp("Input.insertText", {"text": wire.marks[field]})
            if not all(page.ask("mark", field=field, mark=mark) for field, mark in wire.marks.items()):
                raise Changed()
            now, there, _ = page.read(gesture)
            # Writing can wake the button up, or move the focus. What it says and does must be the same.
            if ({**facts, "disabled": None} != {**now, "disabled": None}
                    or now.get("disabled") or there["node"] != found["node"] or there["behind"] != found["behind"]):
                raise Changed()
            clear()
            page.armed = True
            if not page.ask("arm", gesture=gesture, submits=True, seen=[there["facts"], there["box"], there["behind"]]):
                raise Changed()
            args["started"] = True
            page.click(gesture)
            page.outcome("click", gate)
            gate.settle()
        except Changed:
            gate.settle()
            if not wire.sent:
                return dict(gate.outcome("held"), site=page.site)
        finally:
            with contextlib.suppress(Exception):
                page.ask("unmark")
        if not gate.sent:
            # The page wanted the login in a way that is not understood, or not at all.
            return dict(gate.outcome("held"), site=page.site)
        inside = wrong = False
        if wire.answered and not wire.refused:
            # A page that goes on just then is one that nobody knows of.
            with contextlib.suppress(RuntimeError, TimeoutError):
                inside = bool(args.get("entry")) and entered(gate, page)
                wrong = bool(args.get("wrong")) and not inside and says_no(gate, page)
        told = gate.outcome("done", sure=wire.sent and wire.answered and not wire.leaked and not gate.held)
        if told["done"] != "done":
            return told
        told.update(**(dict(entered=True) if inside else {}), **(dict(wrong=True) if wrong else {}))
        if args.get("entry") and gate.turned and origin(gate.turned) == page.site:
            told["turned"] = address_seal(gate.turned)
        return told


def perform(page, args, check_input, facts, found, gate):
    """The gesture itself: how much of it reached the page."""
    gesture, kind = args["gesture"], args["gesture"]["kind"]
    gate.before = page.ask("holds") if kind in ("type", "press") else None

    def start():
        page.same_place()
        check_input(0)
        if time.time() * 1000 >= args["expiresAt"]:
            raise ValueError("Too late")
        gate.start()
        args["started"] = True

    if kind == "click" and facts["role"] == "select":
        # The list itself would open in a window no picture shows: the arrows choose instead.
        start()
        return "done" if page.ask("focus", gesture=gesture) else "part"
    page.armed = facts["role"] != "frame"
    if page.armed and not page.ask(
            "arm", gesture=gesture, submits=args["submits"],
            seen=[found["facts"], found["box"], found["behind"]]):
        raise Changed()
    start()
    try:
        getattr(page, kind)(gesture)
        # Another site's frame hears the press by itself: nothing can be read back from it.
        done = page.outcome(kind, gate) if page.armed else "done"
    except Changed:
        done = "none"
    if done == "none":
        args["started"] = False
        raise Changed()
    return done


def report(page, args, check_input):
    """What the page says at the end, for the bot to check the result: the words of an approved site."""
    page.same_place()
    found = page.ask("report")
    page.same_place()
    return dict(ok=True, page=found)


def open_page(browser, port, args, check_input):
    """The page of the job for its person, in an empty browser that Pilot does not go on with."""
    browser.check_url(args["url"])
    target, _ = browser.front_tab(port)
    with contextlib.closing(PilotClient(page_secrets.discover_ws_url(port))) as client:
        client.connect()
        session = page_secrets.attach(client, target)
        check_input(0)
        args["started"] = True
        failed = client.call("Page.navigate", {"url": args["url"]}, session_id=session, timeout_s=15).get("errorText")
    return dict(ok=False, error="freefall_no_page") if failed else dict(ok=True)


# Those that send something need the browser held: see pilot_hold.
LOOKS, GESTURES = dict(capture=capture, check=check, report=report), dict(act=act, login=login)


def step(browser, port, args, check_input, gate=None, known=set):
    """One operation, and the time it ended: the next one asks that nobody touched the screen since. `known`: says what
    a look may not tell, once it is over."""
    since = args.get("since")
    try:
        check_input(0 if since is None else max(0, int(time.time() * 1000) - since))
        told = () if gate else known()
        if gate:
            gate.open()
        if args.get("reopen"):
            reopen(browser, port, args, check_input, gate)
        if args["op"] in ("start", "send"):
            result = dict(start=first_page, send=send)[args["op"]](browser, port, args, check_input, gate)
        elif args["op"] == "open":
            result = open_page(browser, port, args, check_input)
        else:
            with contextlib.closing(PilotPage(browser, port, args["sites"], gate, () if gate else told)) as page:
                result = (GESTURES if gate else LOOKS)[args["op"]](page, args, check_input)
        with contextlib.nullcontext(gate.client) if gate else contextlib.closing(page_secrets.connect(port)) as client:
            result = pilot_kept.hidden(client, result, gate.secrets if gate else {*told, *known()})
        check_input(0)
        return dict(result, clock=int(time.time() * 1000))
    except (Changed, NoPage) as error:
        if args.get("started"):
            return dict(ok=False, stopped=True, uncertain=True, error="freefall_stopped")
        return dict(ok=False, error="freefall_no_page" if isinstance(error, NoPage) else "freefall_page_changed", clock=int(time.time() * 1000))
    except OtherWindow:
        return dict(ok=False, stopped=True, uncertain=bool(args.get("started")), error="freefall_window")
    except Elsewhere as found:
        return dict(ok=False, error="freefall_elsewhere", site=str(found)[:200], clock=int(time.time() * 1000))
    except Unwatched:
        return dict(ok=False, stopped=True, uncertain=bool(args.get("started")), error="freefall_unwatched")
    except Repeats:
        return dict(ok=False, stopped=True, uncertain=False, error="freefall_repeats")
    except Dialog:
        return dict(ok=False, stopped=True, uncertain=bool(args.get("started")), error="freefall_page_asks")
