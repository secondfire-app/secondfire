"""Pilot's own hands on the managed page: see it, read what a gesture would land on, do one gesture.

Nothing here decides whether a gesture is harmless. It reports what is really there, and performs
one gesture only while the page still is what was reported. Pictures leave with secret fields
already covered, and typed text is never logged or returned.
"""
import base64
import contextlib
import hashlib
import json
import secrets
import time
from pathlib import Path
from urllib.parse import urlsplit

import page_secrets
from pilot_gate import Dialog, Gate, PilotClient, Unwatched, approved, origin
from pilot_draft import Draft, fits
from pilot_own import Own
from pilot_photo import BLANK, Lost, Photo, Stage, cookies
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


class Changed(Exception):
    """The page is no longer what was read. Nothing reached it."""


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
    def __init__(self, browser, port, sites):
        self.browser, self.port, self.sites, self.armed = browser, port, sites, False
        self.target, self.url, self.site = front_site(browser, port)
        if not approved(self.site, sites):
            raise Elsewhere(self.site)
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
            # A page the browser gives no site, whatever its address says, is nobody's to approve.
            if frame.get("securityOrigin") != self.site:
                raise NoPage()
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
                    with contextlib.closing(self.browser.Purchases(self.port, self.target)) as purchases:
                        point = dict(x=gesture["x"], y=gesture["y"], width=0, height=0)
                        if purchases.click(point, True) is not None:
                            facts = dict(facts, purchase=True)
        self.same_place()
        seal = hashlib.sha256(json.dumps(
            [self.target, self.window, self.url, self.frame, self.loader, gesture, facts, found],
            sort_keys=True).encode()).hexdigest()
        return facts, found, seal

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
        except (RuntimeError, TimeoutError):
            # A page about to be replaced may not answer until the next one is there.
            gate.settle()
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
        if blocked == "submit":
            gate.held.append(seen["sends"])
            return "done"
        last = {"click": "click", "press": "keydown", "type": "beforeinput"}[kind]
        if last in passed and (not blocked or kind == "press" and blocked == "keyup"):
            return "done"
        if blocked and not [name for name in passed if name != "pointerdown"]:
            return "none"
        return "part"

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
            "same", gesture=gesture, revision=args["revision"], data=page.shot()):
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
    elif not page.ask("same", gesture=gesture, revision=args["revision"], data=page.shot()):
        raise Changed()
    yes, talks = bool(args.get("pin")), bool(args.get("line"))
    draft, wire = page.draft(gesture, facts)
    # The card and the page must agree on whether there is a draft, and on every word of it.
    if yes and ((draft or {}).get("seal") != args.get("draft") or not wire or draft and talks):
        raise Changed()
    with Gate(page, yes=yes, submits=args["submits"], leads=args.get("leads"), link=found["opens"],
              wire=wire if yes else None, clear=clearance(args, check_input), draft=wire, talks=talks, own=own(args)) as gate:
        if gate.lines.keeps and not talks and not (yes and draft):
            # Nothing could be seen of what this gesture says there, so a person is asked first.
            return dict(ok=True, done="asked", site=page.site[:200], line=True)
        done = perform(page, args, check_input, facts, found, gate)
        gate.settle()
        # Nothing of a page that moved on to another site is asked here: the next look tells.
        aside = dict(aside=sorted(set(gate.aside))[:5]) if gate.aside else {}
        if gate.slipped():
            done = "part"
        if yes and wire.found:
            aside.update(left(gate))
        elif yes and not talks and not gate.held and page.site in gate.aside:
            # The site tried something, and none of it was the message.
            gate.held.append(page.site)
        # Nobody knows what came of it, so the page may not go on either.
        gate.stopped |= yes and done == "part"
        # From here on nothing of a page that was stopped can try again, whatever the person answers and whenever.
        ended = gate.end()
        aside.update(unheard(gate))
        if done == "part":
            return dict(ok=True, done=done, **aside)
        if not gate.held:
            return dict(dict(ok=True, done=done, **aside), **reopened(gate, ended))
        if gate.stopped:
            if not ended or gate.sent or gate.lines.spoke or gate.slipped():
                return dict(ok=True, done="part", **aside)
            if gate.lines.held and not gate.photo and gate.lines.held == len(gate.held):
                # There is nothing to keep of it. After a yes the page is opened again, to press once more.
                again = dict(pin=likeness, reopen=address_seal(page.url)) if likeness else {}
                to = next((site for site in gate.held if not approved(site, [page.site])), page.site)
                return dict(ok=True, done="held", closed=True, line=True, site=to[:200], **again, **aside)
            to = origin(gate.photo.all["url"]) if gate.photo else gate.held[0]
            kept = gate.photo and gate.photo.keep(
                args["expiresAt"], here=page.url, target=page.target, leads=to,
                salt=(salt := secrets.token_hex(16)), cookies=cookies(page.client, page.session, gate.photo.all["url"], salt))
            shown = dict(photo=dict(kept, draft=wire.card, adds=gate.adds)) if kept else {}
            return dict(ok=True, done="held", closed=True, site=to[:200], **aside, **shown)
        gate.close_opened()
        undone = page.undo(gate.before)
        # Taking it back is one more change the page may want to save.
        gate.settle()
        if not gate.end() or gate.sent or gate.lines.spoke or gate.slipped() or not undone:
            return dict(ok=True, done="part", **aside)
        return dict(ok=True, done="held", site=gate.held[0][:200], **(dict(closed=True) if gate.stopped else {}), **aside)


def reopened(gate, ended):
    """What the yes was for is done, and something else the page tried was stopped. The page was closed for that, so
    it is opened again, as anybody would: at the address it had. See `step`. Not when it would then send just what was
    stopped: from there on the person has to look."""
    if not gate.stopped:
        return {}
    if not ended or gate.slipped(after=False):
        return dict(done="part")
    return dict(closed=True, **(dict(gone=True) if gate.gone_for_good() else dict(back=gate.back)))


def own(args, *more):
    """What of this job a page may not pass on. `more`: what only this step knows."""
    told, gesture = args.get("own") or {}, args.get("gesture") or {}
    return Own([*told.get("wrote", ()), *([gesture["text"]] if gesture.get("kind") == "type" else [])], [*told.get("shown", ()), *more])


def address_seal(url):
    return hashlib.sha256(url.encode()).hexdigest()


def reopen(browser, port, args, check_input):
    """The page that was closed, as Chromium itself remembers it, once it is again what the person read about.
    What it sends as it opens leaves as with any page: only its address can be compared before that."""
    target, url = browser.front_tab(port)
    if url != BLANK:
        raise Changed()
    with contextlib.closing(PilotClient(page_secrets.discover_ws_url(port))) as client:
        client.connect()
        session = page_secrets.attach(client, target)
        known = client.call("Page.getNavigationHistory", session_id=session)
        before = known["entries"][:known["currentIndex"]][-1:]
        url = before[0]["url"] if before else ""
        if address_seal(url) != args["reopen"] or not approved(origin(url), args["sites"]):
            raise Changed()
        clearance(args, check_input)()
        client.call("Page.navigateToHistoryEntry", {"entryId": before[0]["id"]}, session_id=session)
    end = time.monotonic() + REOPEN_S
    while time.monotonic() < end:
        with contextlib.suppress(Changed, NoPage, Elsewhere, RuntimeError), contextlib.closing(
                PilotPage(browser, port, args["sites"])) as page:
            facts, found, _ = page.read(args["gesture"])
            if page.likeness(args["gesture"], facts, found) == args["pin"]:
                return
        time.sleep(0.2)
    raise Changed()


def left(gate):
    """What is known of a message that left."""
    if gate.halfway():
        return dict(sent=True, halfway=True, aside=sorted(set(gate.aside + gate.held))[:5])
    return {"refused" if gate.refused() else "sent": True}


def unheard(gate):
    """That a page which came after the gesture spoke on a connection it keeps open, or tried to."""
    return dict(unheard=True) if gate.lines.unheard else {}


def send(browser, port, args, check_input):
    """Let out the photo of a card, once, from an empty document of its site. Then show the page again."""
    # Whatever comes of it, there is no photo from here on.
    photo = Photo.take(**args["photo"])
    if browser.front_tab(port) != (photo.all["target"], BLANK):
        raise Changed()
    with contextlib.closing(Stage(page_secrets.discover_ws_url(port))) as empty:
        empty.connect()
        empty.put(photo.all["target"], photo.all["here"])
    with contextlib.closing(PilotPage(browser, port, args["sites"])) as page:
        if cookies(page.client, page.session, photo.all["url"], photo.all["salt"]) != photo.all["cookies"]:
            raise Lost()
        with Gate(page, yes=True, submits=True, leads=photo.all["leads"], wire=photo,
                  clear=clearance(dict(args, expiresAt=min(args["expiresAt"], photo.all["expiresAt"])), check_input), own=own(args)) as gate:
            page.same_place()
            gate.start()
            args["started"] = True
            photo.send(page)
            gate.settle()
            aside = dict(aside=sorted(set(gate.aside))[:5]) if gate.aside else {}
            if gate.slipped() or not photo.found:
                gate.stopped = True
                sure = gate.end() and not photo.found and not gate.slipped()
                aside.update(dict(closed=True, site=page.site) if sure else left(gate) if photo.found else {})
                return dict(ok=True, done="held" if sure else "part", **aside)
            aside.update(left(gate))
            more = reopened(gate, gate.end())
            aside.update(unheard(gate))
    # Only a form brings a page of its own.
    back = more.pop("back", None) if photo.all["form"] else None if more.get("gone") else photo.all["here"]
    if back and more.get("done") != "part" and approved(origin(back), args["sites"]):
        show(port, photo.all["target"], back)
    return dict(dict(ok=True, done="done", **aside), **more)


def clearance(args, check_input):
    """What must still be true at the very moment something leaves."""
    def clear():
        check_input(0)
        if time.time() * 1000 >= args["expiresAt"]:
            raise ValueError("Too late")
    return clear


def login(page, args, check_input):
    """Sign in with a saved login. The page only ever holds marks: see pilot_send.Login."""
    gesture, clear = args["gesture"], clearance(args, check_input)
    facts, found, seal = page.read(gesture)
    if seal != args["seal"] or page.pin(facts, found) != args["pin"] or page.site != args["site"]:
        raise Changed()
    wire = Login(page.site, page.frame, page.session, args["values"])
    # It would write down what a form sends.
    page.browser.AgentBrowser(page.port).batch([["close"]], timeout=4)
    # The page only knows the marks. The site may tell it the real ones later.
    ours = own(args, *wire.values.values(), *wire.marks.values(), wire.marks["username"].partition("@")[0])
    with Gate(page, yes=True, submits=True, wire=wire, clear=clear, own=ours) as gate:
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
                return dict(ok=True, done="held", site=page.site)
        finally:
            with contextlib.suppress(Exception):
                page.ask("unmark")
        if not gate.sent and not gate.slipped() and gate.end():
            # The page wanted the login in a way that is not understood, or not at all.
            return dict(ok=True, done="held", site=page.site)
        good = wire.sent and wire.answered and not wire.leaked and not gate.held and not gate.slipped()
        aside = dict(aside=sorted(set(gate.aside))[:5]) if gate.aside else {}
        gate.stopped |= not good
        ended = gate.end()
        aside.update(unheard(gate))
        return dict(dict(ok=True, done="done" if good else "part", **aside), **(reopened(gate, ended) if good else {}))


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
    """Bring the page the person approved with the job to the front tab."""
    browser.check_url(args["url"])
    target, url = browser.front_tab(port)
    if url == args["url"]:
        return dict(ok=True)
    def ready():
        check_input(0)
        args["started"] = True
    return dict(ok=True) if show(port, target, args["url"], ready) else dict(ok=False, error="freefall_no_page")


def show(port, target, url, ready=lambda: None):
    with contextlib.closing(PilotClient(page_secrets.discover_ws_url(port))) as client:
        client.connect()
        session = page_secrets.attach(client, target)
        ready()
        return not client.call("Page.navigate", {"url": url}, session_id=session, timeout_s=15).get("errorText")


OPERATIONS = dict(capture=capture, check=check, act=act, login=login, report=report)


def step(browser, port, args, check_input):
    """One operation, and the time it ended: the next one asks that nobody touched the screen since."""
    since = args.get("since")
    try:
        check_input(0 if since is None else max(0, int(time.time() * 1000) - since))
        if args["op"] == "open":
            result = open_page(browser, port, args, check_input)
        elif args["op"] == "send":
            result = send(browser, port, args, check_input)
        elif args["op"] == "where":
            result = dict(ok=True, site=front_site(browser, port)[2][:200])
        else:
            if args.get("reopen"):
                reopen(browser, port, args, check_input)
            with contextlib.closing(PilotPage(browser, port, args["sites"])) as page:
                result = OPERATIONS[args["op"]](page, args, check_input)
            back = result.pop("back", None)
            if back and approved(origin(back), args["sites"]):
                show(port, page.target, back, lambda: check_input(0))
        check_input(0)
        return dict(result, clock=int(time.time() * 1000))
    except (Changed, Lost):
        return dict(ok=False, error="freefall_page_changed", clock=int(time.time() * 1000))
    except OtherWindow:
        return dict(ok=False, stopped=True, uncertain=bool(args.get("started")), error="freefall_window")
    except Elsewhere as found:
        return dict(ok=False, error="freefall_elsewhere", site=str(found)[:200], clock=int(time.time() * 1000))
    except NoPage:
        return dict(ok=False, error="freefall_no_page", clock=int(time.time() * 1000))
    except Unwatched:
        return dict(ok=False, stopped=True, uncertain=bool(args.get("started")), error="freefall_unwatched")
    except Repeats:
        return dict(ok=False, stopped=True, uncertain=False, error="freefall_repeats")
    except Dialog:
        return dict(ok=False, stopped=True, uncertain=bool(args.get("started")), error="freefall_page_asks")
