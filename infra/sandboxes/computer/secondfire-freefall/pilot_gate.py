"""What a gesture makes the browser send is held back, unless a person said yes to it.

Reading a page never tells everything its scripts will do. So Chromium itself asks about each request
from just before a gesture until the page is quiet again. One rule for every tab, old or new, however
its page got there: a form, or a request that can change something, leaves only for the site that a
person read on the card of this very action. Requests that only read go on. What Chromium shows but
cannot hold, such as a request of a shared worker, is told apart as sent.
"""
import contextlib
import json
import re
import time
from urllib.parse import urlsplit

import page_secrets

READS = ("GET", "HEAD", "OPTIONS")
# How long the page must send nothing new, and how long to wait for that at most.
QUIET_S, MOST_S = 0.3, 1.5
# A page that was just replaced may still be busy with going away, and send only after that.
LEAVES_S = 1
# How long after the gesture a page may still be on its way, and how long its loading may take to end once
# it was told to stop. The supervisor gives the whole step 25 seconds.
ARRIVE_S, STOP_S = 10, 2
# How long a request may wait for the page to say what it is part of, and all tabs to be watched.
TELL_S, WATCHED_S = 0.15, 4
WATCH = {"autoAttach": True, "waitForDebuggerOnStart": True, "flatten": True}
# Chromium's answer for a tab that is closed already.
CLOSED = "'code': -32001"
PAGES, SHARED = ("page", "iframe"), ("service_worker", "shared_worker")
HOLD = [("Fetch.enable", {"patterns": [{"urlPattern": "*"}]}), ("Network.enable", {"maxPostDataSize": 0})]
HOLD_PAGE = [("Page.enable", {}), ("Network.setBypassServiceWorker", {"bypass": True}), *HOLD]


class Dialog(Exception):
    """The page opened a question of its own. It is left for the person."""


class Unwatched(Exception):
    """Some tab of the browser could send something without being seen."""


def origin(address):
    parts = urlsplit(address)
    return f"{parts.scheme}://{parts.netloc.lower()}" if parts.scheme in ("http", "https") else "null"


def approved(site, sites):
    """Whether a person said yes to this site: that very one, its secure address, or its www name."""
    def names(one):
        parts = urlsplit(one)
        host = parts.netloc.removeprefix("www.")
        # The same address with a lock. A port of its own is another service.
        return {(parts.scheme, host), ("https", host)} if parts.port is None else {(parts.scheme, host)}

    parts = urlsplit(site)
    return (parts.scheme, parts.netloc.removeprefix("www.")) in set().union(*map(names, sites))


def family(site):
    """Sites with the same last two labels are taken as one owner's, only to choose what to say."""
    return (urlsplit(site).hostname or "").split(".")[-2:]


class PilotClient(page_secrets.CdpClient):
    gate = None

    def post(self, method, params, session):
        """A command nobody waits the answer of, sent while another one is still running."""
        number = self._next_id
        self._next_id += 1
        to = dict(sessionId=session) if session else {}
        self._send(1, json.dumps(dict(id=number, method=method, params=params, **to)).encode())
        return number

    def _handle_event(self, message):
        if self.gate:
            self.gate.hear(message.get("method"), message.get("params") or {}, message.get("sessionId"))
        if message.get("method") == "Page.javascriptDialogOpening" and not (self.gate and self.gate.closing):
            raise Dialog()
        super()._handle_event(message)

    def _skipped_event(self, head):
        super()._skipped_event(head)
        found = re.match(rb'\{"method":"Fetch\.requestPaused","params":\{"requestId":"([^"]+)"', head)
        if self.gate and found:
            self.gate.refuse_unread(found.group(1).decode())


class Gate:
    """One gesture's requests. `yes` is a person's own yes to it, `submits` one to sending a form.

    `leads` is the other site that the card of this action showed, if any. `link` is the whole address
    of the link under the gesture.
    """

    def __init__(self, page, yes=False, submits=False, leads=None, link=None):
        self.client, self.main, self.target = page.client, page.session, page.target
        self.site, self.sites, self.loader = origin(page.url), page.sites, page.loader
        self.yes, self.submits = yes, submits
        self.covered = [self.site, *([leads] if leads else [])]
        # Nothing is anybody's fault before the gesture: what the page was already doing goes on.
        self.started = self.settled = self.closing = self.left = False
        self.sessions, self.asked, self.opened = {self.main}, {}, {}
        # Pages on their way, by the frame they go to. What the page before them sends as it goes away,
        # it sends when they arrive, however long that takes.
        self.coming, self.arrived, self.until = {}, 0, 0
        # The parts of the page that came after the gesture, and which part each request is from.
        self.fresh, self.parts = set(), {}
        # The tabs themselves. Only the pressed link says where one may go: a script that sends a tab to
        # an address with a question mark can put anything there, or make the site do something.
        self.link, self.tabs = link, {page.frame}
        # How each address of a frame inside a page was asked for.
        self.forms, self.plain = set(), set()
        self.waiting, self.passed = [], set()
        # What a tab let go, as the whole browser knows it.
        self.cleared = set()
        self.last = time.monotonic()
        # Where what was held was going. `aside` is what the gesture can do without.
        self.held, self.aside, self.sent, self.lost = [], [], False, False
        # Everything Chromium says it sent that can change something, and what it asked about first.
        self.seen, self.paused = {}, set()

    def __enter__(self):
        self.client.gate = self
        # The browser asks as well, after the page: a frame of another site is not watched any more once the
        # page around it goes away, and sends just then. First, since pages take it on as they are watched.
        self.client.call(*HOLD[0])
        # Frames of other sites that an earlier look already joined are not announced again.
        for session in (self.main, *self.client._frame_sessions):
            self.watch(session, "page")
        everywhere = [{"type": kind} for kind in ("page", *SHARED)]
        self.client.call("Target.setAutoAttach", {**WATCH, "filter": everywhere})
        # A page can make another tab, or a script that lives without one, send for it.
        end = time.monotonic() + WATCHED_S
        while not self.watched():
            if time.monotonic() >= end:
                raise Unwatched()
            self.client.call("Browser.getVersion")
        # A page the browser kept whole for the Back button would wake up as it was before it was
        # watched, and send. With the browser's cache those go too: Back loads the page again.
        self.client.call("Network.clearBrowserCache", session_id=self.main)
        return self

    def start(self):
        """From here on, what the browser sends is the gesture's."""
        self.started, self.until = True, time.monotonic() + ARRIVE_S

    def watch(self, session, kind):
        self.sessions.add(session)
        # The requests of a page's own workers are asked about as the page's.
        needs = HOLD_PAGE if kind in PAGES else HOLD if kind in SHARED else []
        for method, params in (*needs, ("Target.setAutoAttach", WATCH)):
            number = self.client.post(method, params, session)
            self.client._pending[number] = None
            self.asked[number] = session, method

    def watched(self):
        """Whether the browser confirmed that each tab is watched. One that closed needs nothing."""
        for number, (session, method) in list(self.asked.items()):
            answer = self.client._pending[number]
            if answer is None and session in self.sessions:
                continue
            del self.asked[number], self.client._pending[number]
            # A script without a tab has no parts of its own to watch.
            wrong = answer and "error" in answer and method != "Target.setAutoAttach"
            if wrong and session in self.sessions and answer["error"].get("code") != -32001:
                raise Unwatched()
        return not self.asked

    def hear(self, method, params, session):
        if method == "Target.attachedToTarget":
            info, child = params["targetInfo"], params["sessionId"]
            # This page is watched already, by the session that reads it.
            if info["targetId"] == self.target:
                return
            if info["type"] == "page":
                self.tabs.add(info["targetId"])
                if self.started:
                    self.opened[info["targetId"]] = child
            self.watch(child, info["type"])
            if params["waitingForDebugger"]:
                self.client.post("Runtime.runIfWaitingForDebugger", {}, child)
        elif method == "Target.detachedFromTarget":
            self.sessions.discard(params["sessionId"])
            for frame in [frame for frame, (_, at) in self.coming.items() if at == params["sessionId"]]:
                del self.coming[frame]
        elif method == "Page.frameNavigated":
            frame = params["frame"]
            if self.ends(frame["loaderId"]):
                self.last = self.arrived = time.monotonic()
            if (session == self.main and not frame.get("parentId") and frame["loaderId"] != self.loader
                    and origin(frame["url"]) != "null"):
                self.left = True
            if self.left and session == self.main:
                self.fresh.add(frame["loaderId"])
        elif method == "Page.javascriptDialogOpening" and self.started and not self.yes:
            # The rest of the page's script waits behind it, and would run once nobody holds it any
            # more. Cancel is the only answer that asks for nothing.
            self.client.post("Page.handleJavaScriptDialog", {"accept": False}, session)
        elif method == "Page.frameRequestedNavigation":
            asked = self.forms if params["reason"].startswith("formSubmission") else self.plain
            asked.add(params["url"].partition("#")[0])
            self.decide()
        elif method == "Network.requestWillBeSent":
            if self.started and params["request"]["method"] not in READS:
                self.last = time.monotonic()
                self.seen[params["requestId"]] = origin(params["request"]["url"])
                self.parts[params["requestId"]] = params["loaderId"]
        elif method == "Network.loadingFailed":
            # Nothing arrives: the site had no page to give, it was a file, or another address took over.
            self.ends(params["requestId"])
            if params.get("blockedReason"):
                self.seen.pop(params["requestId"], None)
        elif method == "Fetch.requestPaused":
            if session is None and params.get("networkId") in self.cleared - {None}:
                self.client.post("Fetch.continueRequest", dict(requestId=params["requestId"]), None)
                return
            self.last = time.monotonic()
            self.paused.add(params.get("networkId"))
            self.waiting.append((self.last, params, session))
            self.decide()

    def ends(self, number):
        """This page is not on its way any more. Whether it was."""
        frames = [frame for frame, (coming, _) in self.coming.items() if coming == number]
        for frame in frames:
            del self.coming[frame]
        return bool(frames)

    def decide(self, all_of_them=False):
        waiting, self.waiting = self.waiting, []
        for since, params, session in waiting:
            late = all_of_them or time.monotonic() - since >= TELL_S
            form = self.form(params, late)
            if form is None or not (late or self.known(params, session)):
                self.waiting.append((since, params, session))
                continue
            asked = dict(requestId=params["requestId"])
            # Nobody would tell when a page that no tab asked about arrives.
            page = params["resourceType"] == "Document" and session is not None
            if page:
                # A frame waits for one page at a time: this one takes over, also when it is refused.
                self.coming.pop(params["frameId"], None)
            if self.allows(params, session, form):
                self.passed.add(params["requestId"])
                self.cleared.add(params.get("networkId"))
                if page:
                    self.coming[params["frameId"]] = params["networkId"], session
                self.client.post("Fetch.continueRequest", asked, session)
            else:
                self.client.post("Fetch.failRequest", dict(asked, errorReason="Aborted"), session)

    def known(self, params, session):
        """Whether the page said which part of it sends this. Only one that went away leaves a doubt."""
        reads = params["request"]["method"] in READS
        return reads or not self.left or session != self.main or params.get("networkId") in self.parts

    def form(self, params, late):
        """Whether the browser sends a form, or an address a script made up for a tab, which can say
        and do as much. None while a frame's page may still say that it is not.
        """
        request = params["request"]
        if params["resourceType"] != "Document":
            return False
        if request["method"] not in READS or request["url"] in self.forms:
            return True
        # Only an address with a question mark can carry a form. A redirect was asked for by a site.
        if ("?" not in request["url"] or request["url"] == self.link or not self.started
                or params.get("redirectedRequestId") in self.passed):
            return False
        if params["frameId"] in self.tabs:
            return True
        if request["url"] in self.plain:
            return False
        return True if late else None

    def allows(self, params, session, form):
        request, kind = params["request"], params["resourceType"]
        if not self.started or request["method"] in READS and not form:
            return True
        site = origin(request["url"])
        if self.yes and approved(site, self.covered) and (self.submits or not form):
            self.sent = True
            return True
        # Counting visits, or telling another company about them, is no reason to ask a person. Nor
        # can they be asked for a page that came after the gesture: it goes without.
        known = approved(site, [*self.sites, *self.covered]) or family(site) == family(self.site)
        later = self.parts.get(params.get("networkId")) in self.fresh
        aside = not known or kind in ("Ping", "CSPViolationReport") or later
        # What was sent and then passed on to another site is not something of its own.
        whole = form or params.get("redirectedRequestId") in self.passed
        (self.aside if aside and not whole else self.held).append(site)
        return False

    def slipped(self):
        """Whether nobody knows what came of it: a page never arrived, or something left that could not be
        held, for a site this yes does not cover.
        """
        return self.lost or any(
            number not in self.paused and not (self.yes and approved(site, self.covered))
            for number, site in self.seen.items())

    def refuse_unread(self, request):
        """Too large to read whose it is, so every tab is told to stop it."""
        for session in (None, *self.sessions):
            self.client.post("Fetch.failRequest", dict(requestId=request, errorReason="Aborted"), session)
        self.held.append(self.site)
        # A second yes would end the same way, so there is nothing left to ask.
        self.sent = self.sent or self.yes

    def settle(self):
        """Wait until the page has sent nothing new for a moment, and what was on its way is there."""
        self.last = start = time.monotonic()
        self.quiet(start, self.until)
        if self.coming:
            # Let go now, the page would still be replaced later, with nobody to hold what it sends then.
            # Its site was asked already, so what came of that is not known.
            self.sent = self.lost = True
            for session in {session for _, session in self.coming.values()} & self.sessions:
                with contextlib.suppress(RuntimeError):
                    self.client.call("Page.stopLoading", session_id=session)
            self.quiet(start, time.monotonic() + STOP_S)
        self.decide(all_of_them=True)
        self.watched()
        self.settled = True

    def quiet(self, start, until):
        while True:
            now = time.monotonic()
            # A page that just arrived gets a moment of its own.
            still = now >= max(min(self.last + QUIET_S, max(start, self.arrived) + MOST_S), self.arrived + LEAVES_S)
            if still and (not self.coming or now >= until):
                return
            self.client.call("Browser.getVersion")
            self.decide()
            time.sleep(0.02)

    def close_opened(self):
        """What the gesture opened goes with it when it is held: asked again, it opens once."""
        for target, session in self.opened.items():
            # What a page sends while it is closed can no longer be held, so its scripts end first. A tab
            # whose scripts cannot be ended is closed all the same: left open, it would go on sending.
            # What it sends then nobody sees, so the outcome is not known.
            try:
                self.client.call("Emulation.setScriptExecutionDisabled", {"value": True}, session_id=session,
                                 timeout_s=WATCHED_S)
            except (RuntimeError, TimeoutError) as error:
                self.sent = self.sent or CLOSED not in str(error)
            with contextlib.suppress(RuntimeError):
                self.client.call("Target.closeTarget", {"targetId": target})

    def __exit__(self, *_):
        # Leaving lets go of every request still held: hear them all first, also on the way out.
        self.closing = True
        try:
            if self.settled or not self.started:
                self.client.call("Browser.getVersion")
            else:
                self.settle()
            self.decide(all_of_them=True)
        finally:
            self.client.gate = None
