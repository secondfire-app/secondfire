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
# How long an address may wait for the page to say how it was asked for, and all tabs to be watched.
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
        self._send(1, json.dumps(dict(id=number, method=method, params=params, sessionId=session)).encode())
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

    `leads` is the other site that the card of this action showed, if any.
    """

    def __init__(self, page, yes=False, submits=False, leads=None, link=None):
        self.client, self.main, self.target = page.client, page.session, page.target
        self.site, self.sites, self.loader = origin(page.url), page.sites, page.loader
        self.yes, self.submits = yes, submits
        self.covered = [self.site, *([leads] if leads else [])]
        # Nothing is anybody's fault before the gesture: what the page was already doing goes on.
        self.started = self.settled = self.closing = self.left = False
        self.sessions, self.asked, self.opened = {self.main}, {}, {}
        # How each address was asked for. The page of a new tab cannot tell: only the pressed link can.
        self.forms, self.plain = set(), {link} if link else set()
        self.waiting, self.passed = [], set()
        self.last = time.monotonic()
        # Where what was held was going. `aside` is what the gesture can do without.
        self.held, self.aside, self.sent = [], [], False
        # Everything Chromium says it sent that can change something, and what it asked about first.
        self.seen, self.paused = {}, set()

    def __enter__(self):
        self.client.gate = self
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
            if info["type"] == "page" and self.started:
                self.opened[info["targetId"]] = child
            self.watch(child, info["type"])
            if params["waitingForDebugger"]:
                self.client.post("Runtime.runIfWaitingForDebugger", {}, child)
        elif method == "Target.detachedFromTarget":
            self.sessions.discard(params["sessionId"])
        elif method == "Page.frameNavigated":
            frame = params["frame"]
            if (session == self.main and not frame.get("parentId") and frame["loaderId"] != self.loader
                    and origin(frame["url"]) != "null"):
                self.left = True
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
        elif method == "Network.loadingFailed" and params.get("blockedReason"):
            self.seen.pop(params["requestId"], None)
        elif method == "Fetch.requestPaused":
            self.last = time.monotonic()
            self.paused.add(params.get("networkId"))
            self.waiting.append((self.last, params, session))
            self.decide()

    def decide(self, all_of_them=False):
        waiting, self.waiting = self.waiting, []
        for since, params, session in waiting:
            late = all_of_them or time.monotonic() - since >= TELL_S
            form = self.form(params, late)
            if form is None:
                self.waiting.append((since, params, session))
                continue
            asked = dict(requestId=params["requestId"])
            if self.allows(params, session, form):
                self.passed.add(params["requestId"])
                self.client.post("Fetch.continueRequest", asked, session)
            else:
                self.client.post("Fetch.failRequest", dict(asked, errorReason="Aborted"), session)

    def form(self, params, late):
        """Whether the browser is sending a form. None while the page may still say that it is not."""
        request = params["request"]
        if params["resourceType"] != "Document":
            return False
        if request["method"] not in READS or request["url"] in self.forms:
            return True
        # Only an address with a question mark can carry a form. A redirect was asked for by a site.
        if ("?" not in request["url"] or request["url"] in self.plain or not self.started
                or params.get("redirectedRequestId") in self.passed):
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
        aside = not known or kind in ("Ping", "CSPViolationReport") or self.left and session == self.main
        # What was sent and then passed on to another site is not something of its own.
        whole = form or params.get("redirectedRequestId") in self.passed
        (self.aside if aside and not whole else self.held).append(site)
        return False

    def slipped(self):
        """Whether something left that nobody could hold, for a site this yes does not cover."""
        return any(number not in self.paused and not (self.yes and approved(site, self.covered))
                   for number, site in self.seen.items())

    def refuse_unread(self, request):
        """Too large to read whose it is, so every tab is told to stop it."""
        for session in self.sessions:
            self.client.post("Fetch.failRequest", dict(requestId=request, errorReason="Aborted"), session)
        self.held.append(self.site)
        # A second yes would end the same way, so there is nothing left to ask.
        self.sent = self.sent or self.yes

    def settle(self):
        """Wait until the page has sent nothing new for a moment."""
        self.last = time.monotonic()
        end = self.last + MOST_S
        while (now := time.monotonic()) < min(end, self.last + QUIET_S):
            self.client.call("Browser.getVersion")
            self.decide()
            time.sleep(0.02)
        self.decide(all_of_them=True)
        self.watched()
        self.settled = True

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
