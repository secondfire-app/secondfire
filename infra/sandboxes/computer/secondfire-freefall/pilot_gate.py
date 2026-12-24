"""What a gesture makes the browser send is held back, unless a person said yes to it.

Reading a page never tells everything its scripts will do. So Chromium itself asks about each request
from just before a gesture until the page is quiet again: a form, or a request that can change
something, does not leave the computer by surprise. Requests that only read go on.
"""
import json
import time
from urllib.parse import urlsplit

import page_secrets

READS = ("GET", "HEAD", "OPTIONS")
# How long the page must send nothing new, and how long to wait for that at most.
QUIET_S, MOST_S = 0.3, 1.5
WATCH = {"autoAttach": True, "waitForDebuggerOnStart": True, "flatten": True}


class Dialog(Exception):
    """The page opened a question of its own. It is left for the person."""


def origin(address):
    parts = urlsplit(address)
    return f"{parts.scheme}://{parts.netloc}" if parts.scheme in ("http", "https") else "null"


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
        message = dict(id=self._next_id, method=method, params=params, sessionId=session)
        self._next_id += 1
        self._send(1, json.dumps(message).encode())

    def _handle_event(self, message):
        if self.gate:
            self.gate.hear(message.get("method"), message.get("params") or {}, message.get("sessionId"))
        if message.get("method") == "Page.javascriptDialogOpening" and not (self.gate and self.gate.closing):
            raise Dialog()
        super()._handle_event(message)


class Gate:
    """One gesture's requests. `yes` is a person's own yes to it, `submits` one to sending a form."""

    def __init__(self, page, yes=False, submits=False):
        self.client, self.main, self.target = page.client, page.session, page.target
        self.site, self.sites, self.loader = origin(page.url), page.sites, page.loader
        self.yes, self.submits = yes, submits
        # Nothing is anybody's fault before the gesture: what the page was already doing goes on.
        self.started = self.settled = self.closing = False
        self.tabs, self.moved, self.forms = {self.main}, set(), set()
        self.last = time.monotonic()
        # Where what was held was going. `aside` is what the gesture can do without.
        self.held, self.aside, self.sent = [], [], False

    def __enter__(self):
        self.client.gate = self
        # Frames of other sites that an earlier look already joined are not announced again.
        for session in (self.main, *self.client._frame_sessions):
            self.watch(session)
        self.client.call("Target.setAutoAttach", WATCH, session_id=self.main)
        self.client.call("Target.setAutoAttach", {**WATCH, "filter": [{"type": "page"}]})
        return self

    def watch(self, session):
        for method, params in (("Page.enable", {}), ("Network.setBypassServiceWorker", {"bypass": True}),
                               ("Fetch.enable", {"patterns": [{"urlPattern": "*"}]})):
            self.client.post(method, params, session)

    def hear(self, method, params, session):
        if method == "Target.attachedToTarget":
            info, child = params["targetInfo"], params["sessionId"]
            if info["type"] == "page":
                self.tabs.add(child)
            # Only what this gesture opens: the other tabs of the browser go on by themselves.
            if info["type"] != "page" or params["waitingForDebugger"]:
                self.watch(child)
                self.client.post("Target.setAutoAttach", WATCH, child)
                self.client.post("Runtime.runIfWaitingForDebugger", {}, child)
        elif method == "Page.frameNavigated":
            frame = params["frame"]
            if (session in self.tabs and not frame.get("parentId") and frame["loaderId"] != self.loader
                    and origin(frame["url"]) != "null"):
                # Another document is there: what it sends to show itself is no longer the gesture.
                self.moved.add(session)
        elif method == "Page.javascriptDialogOpening" and self.started and not self.yes:
            # The rest of the page's script waits behind it, and would run once nobody holds it any
            # more. Cancel is the only answer that asks for nothing.
            self.client.post("Page.handleJavaScriptDialog", {"accept": False}, session)
        elif method == "Page.frameRequestedNavigation":
            if params["reason"] == "formSubmissionGet":
                self.forms.add(params["url"].partition("#")[0])
        elif method == "Fetch.requestPaused":
            self.pause(params, session)

    def pause(self, params, session):
        request, asked = params["request"], dict(requestId=params["requestId"])
        self.last = time.monotonic()
        if self.allows(request, params["resourceType"], session):
            self.client.post("Fetch.continueRequest", asked, session)
        else:
            self.client.post("Fetch.failRequest", dict(asked, errorReason="Aborted"), session)

    def allows(self, request, kind, session):
        form = kind == "Document" and request["url"] in self.forms
        if not self.started or request["method"] in READS and not form:
            return True
        site = origin(request["url"])
        if kind == "Document":
            if self.yes and self.submits and approved(site, self.sites):
                self.sent = True
                return True
            self.held.append(site)
            return False
        if self.yes:
            self.sent = True
            return True
        if session in self.moved:
            return True
        # Counting visits, or telling another company about them, is no reason to ask a person.
        known = approved(site, self.sites) or family(site) == family(self.site)
        aside = not known or kind in ("Ping", "CSPViolationReport")
        (self.aside if aside else self.held).append(site)
        return False

    def settle(self):
        """Wait until the page has sent nothing new for a moment."""
        self.last = time.monotonic()
        end = self.last + MOST_S
        while (now := time.monotonic()) < min(end, self.last + QUIET_S):
            self.client.call("Browser.getVersion")
            time.sleep(0.02)
        self.settled = True

    def __exit__(self, *_):
        # Leaving lets go of every request still held: hear them all first, also on the way out.
        self.closing = True
        try:
            if self.settled or not self.started:
                self.client.call("Browser.getVersion")
            else:
                self.settle()
        finally:
            self.client.gate = None
