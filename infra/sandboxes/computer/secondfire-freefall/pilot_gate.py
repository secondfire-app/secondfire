"""What a gesture makes the browser send is held back, unless a person said yes to it.

Reading a page never tells everything its scripts will do. So Chromium itself asks about each request
from just before a gesture until the page is quiet again. One rule for every tab, old or new, however
its page got there: a form, or a request that can change something, leaves only for the site that a
person read on the card of this very action. Requests that only read go on. What Chromium shows but
cannot hold, such as a request of a shared worker, is told apart as sent.
"""
import base64
import contextlib
import json
import re
import secrets
import threading
import time
from urllib.parse import urlsplit

import page_secrets
from pilot_draft import Draft
from pilot_lines import Lines
from pilot_own import Own
from pilot_photo import BLANK, Photo
from pilot_send import FreshConnections, Login

READS = ("GET", "HEAD", "OPTIONS")
# How long what a page asked for may take to be on hold.
ASKED_S = 1
# How long the page must send nothing new, and how long to wait for that at most.
QUIET_S, MOST_S = 0.3, 1.5
# How long a page that is going away may take to say that it is done with that.
LEAVES_S = 3
# How long after the gesture a page may still be on its way, and how long its loading may take to end once
# it was told to stop. The supervisor gives the whole step 25 seconds.
ARRIVE_S, STOP_S = 10, 2
# How long a request may wait for the page to say what it is part of, and all tabs to be watched.
TELL_S, WATCHED_S = 0.15, 4
WATCH = {"autoAttach": True, "waitForDebuggerOnStart": True, "flatten": True}
# How many times what a gesture opened is closed, when closing it brings more.
MOST_TABS = 3
# Chromium's answer for a tab that is closed already.
CLOSED = "'code': -32001"
PAGES, SHARED = ("page", "iframe"), ("service_worker", "shared_worker")
PASSWORD = re.compile(r"""<input\b[^>]*\btype\s*=\s*["']?password""", re.I)
HOLD = [("Fetch.enable", {"patterns": [{"urlPattern": "*"}]}), ("Network.enable", {"maxPostDataSize": 0})]
HOLD_PAGE = [("Page.enable", {}), ("Network.setBypassServiceWorker", {"bypass": True}), *HOLD]
# Chromium ends a worker two seconds after its page is gone or let go of it, also in the middle of its work.
WORKER_S = 2.5
# Every page and frame says that it is there, and as the very last thing that it is gone. The browser stops
# listening to a page that goes away, but still asks about its requests. So it says it with a request that never
# leaves the browser: to an extension that nobody has, where the rules of the site do not reach. All this happens
# in a world of its own, under a name that the page's scripts cannot guess: one that keeps it from working is
# only taken for a page that is not done.
LEAVING = """((token) => {
  const mine = `${token}-`;
  // The empty page that a tab or a frame begins with hands its window on to the first real one.
  if (self[mine]) return self[mine].begin();
  // Chromium's own, such as what a frame shows when its site cannot be reached.
  if (location.protocol.startsWith('chrome')) return;
  // The one a new tab begins with, when nobody else can put a script in it.
  if (location.href === 'about:blank' && self.origin === 'null' && self === top && !opener) return;
  let id, leaving, order;
  const say = (word) => id && self[token](JSON.stringify([word, id]));
  const gone = () => {
    if (!id) return;
    say('gone');
    fetch(`chrome-extension://${'a'.repeat(32)}/`,
      { method: 'POST', body: mine + id, mode: 'no-cors', keepalive: true }).catch(() => {});
    id = undefined;
  };
  const stop = () => order?.abort();
  const listen = () => {
    stop();
    order = new AbortController();
    const on = (type, heard) => addEventListener(type, (event) => event.isTrusted && heard(event),
      { signal: order.signal });
    // A page hears `pagehide`, then `visibilitychange` if it was in view, then `unload` where that is still
    // allowed. Whoever began to listen after this hears none of them, so nothing of the page comes after `gone`.
    const last = (type, over) => on(type, (event) => {
      if (type === 'pagehide') leaving = !event.persisted;
      if (!leaving) return;
      event.stopImmediatePropagation();
      if (over()) gone();
    });
    const unloads = () => document.featurePolicy?.allowsFeature('unload') !== false;
    last('pagehide', () => document.visibilityState === 'hidden' && !unloads());
    last('visibilitychange', () => !unloads());
    last('unload', () => true);
    // Once more when the page is there: what it listens with from the start is its own business.
    on('pageshow', begin);
  };
  const begin = () => {
    id ??= crypto.getRandomValues(new Uint32Array(3)).join('-');
    leaving = false;
    listen();
    say('fetchLater' in self ? 'later' : '');
  };
  self[mine] = { begin, say, stop };
  begin();
})"""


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


class Stopped(Exception):
    """A person pressed Stop while something was on its way."""


# Set when nobody waits for this step any more.
STOP = threading.Event()


class PilotClient(page_secrets.CdpClient):
    gate = None

    def __init__(self, url):
        super().__init__(url)
        self._then = {}

    def call(self, *args, **more):
        if STOP.is_set() and not (self.gate and self.gate.closing):
            raise Stopped()
        return super().call(*args, **more)

    def post(self, method, params, session, then=None):
        """A command nobody waits the answer of, sent while another one is still running. `then` gets the answer."""
        number = self._next_id
        self._next_id += 1
        if then:
            self._then[number] = then
        to = dict(sessionId=session) if session else {}
        self._send(1, json.dumps(dict(id=number, method=method, params=params, **to)).encode())
        return number

    def _read_frame(self):
        frame = super()._read_frame()
        answer = self._then and re.match(rb'\{"id":\s*(\d+)', frame)
        then = answer and self._then.pop(int(answer.group(1)), None)
        if not then:
            return frame
        then(json.loads(frame))
        return b"null"

    def _handle_event(self, message):
        if self.gate:
            self.gate.hear(message.get("method"), message.get("params") or {}, message.get("sessionId"))
        if message.get("method") == "Page.javascriptDialogOpening" and not (self.gate and (self.gate.closing or self.gate.stopped)):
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
    of the link under the gesture. `wire` is what that card said would leave: a draft or a saved login.
    `draft` reads what a press without a yes tries to send, for the card that will ask about it.
    `talks`: that card said that the page speaks on a connection it keeps open. `own` knows what is of this job.
    `clear` raises when nothing may leave any more: a Stop, a person at the screen, the time that is over.
    """

    def __init__(self, page, yes=False, submits=False, leads=None, link=None, wire=None, clear=None, draft=None, talks=False, own=None):
        self.client, self.main, self.target = page.client, page.session, page.target
        self.site, self.sites, self.loader = origin(page.url), page.sites, page.loader
        self.yes, self.submits, self.wire, self.clear = yes, submits, wire, clear or (lambda: None)
        # What a yes lets go waits here for its own turn. Then the site must answer to it.
        self.fresh_connections, self.leaving, self.releasing, self.answers = None, [], False, {}
        self.covered = [self.site, *([leads] if leads else [])]
        self.unwatched = False
        # Nothing is anybody's fault before the gesture: what the page was already doing goes on.
        self.started = self.settled = self.closing = self.left = False
        self.sessions, self.asked, self.opened, self.inside = {self.main}, {}, {}, set()
        # Pages on their way, by the frame they go to. What the page before them sends as it goes away,
        # it sends when they arrive, however long that takes.
        self.coming, self.arrived, self.until = {}, 0, 0
        # The parts of the page that came after the gesture, and which part each request is from.
        self.fresh, self.parts = set(), {}
        # The tabs themselves. Only the pressed link says where one may go: a script that sends a tab to
        # an address with a question mark can put anything there, or make the site do something.
        self.link, self.tabs = link, {page.frame}
        # The other tabs that were there before the gesture, with all that is in them. No yes is for them.
        self.elders = set()
        # How each address of a frame inside a page was asked for.
        self.forms, self.plain = set(), set()
        self.waiting, self.passed = [], set()
        # What a tab let go. The whole browser asks about it once more.
        self.cleared = set()
        # The pages and frames there are, those that said they are gone, and those that answered the last call.
        self.token = "p" + secrets.token_hex(12)
        self.pages, self.gone, self.here, self.calls = {}, set(), set(), {}
        # Workers do not go with their page at once, and may still send what they are busy with.
        self.workers, self.working = set(), 0
        # The site's service workers, and what those that had to be ended were about to send.
        self.serving, self.ended = {}, {}
        self.talking, self.word, self.called, self.limit = set(), "", None, 0
        self.last = time.monotonic()
        # Where what was held was going. `aside` is what the gesture can do without.
        self.held, self.aside, self.sent, self.lost = [], [], False, False
        # Whether a request of its own was stopped, and the one that a person may be asked about.
        self.own_words = own or Own()
        self.stopped, self.photo, self.draft = False, None, draft or (wire if isinstance(wire, Draft) else None)
        # The page itself with its frames and workers, apart from the other tabs.
        self.own, self.frame, self.serves = {self.main}, page.frame, None
        # Everything Chromium says it sent that can change something, and what it asked about first.
        self.seen, self.paused, self.frames = {}, set(), 0
        # The next page is there, and the one before it says its last words.
        self.going = False
        self.lines = Lines(self, talks)
        # Where the site sent the browser after it took the message, with the last answer there. `astray`: not to
        # a page that says it went well. `shutdown`: how closing the page went, once it had to be.
        self.went, self.onward, self.final, self.astray, self.shutdown = None, None, None, None, None
        # Pages that stand still behind a question of their own, and the address of the page before it was closed.
        self.dialogs, self.back = set(), None
        # `newer`: a page that came after the gesture had something stopped. `ours`: something of this job was.
        self.newer = self.ours = False

    def __enter__(self):
        if self.yes:
            self.fresh_connections = FreshConnections(self.client).__enter__()
        self.lines.__enter__()
        self.client.gate = self
        # The browser asks as well, after the page: a frame of another site is not watched any more once the
        # page around it goes away, and sends just then. First, since pages take it on as they are watched.
        self.client.call(*HOLD[0])
        # Frames of other sites that an earlier look already joined are not announced again.
        for session in (self.main, *self.client._frame_sessions):
            self.own.add(session)
            if self.lines.talks:
                self.lines.free.add(session)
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
        if kind == "worker":
            self.workers.add(session)
        # The requests of a page's own workers are asked about as the page's.
        needs = HOLD_PAGE if kind in PAGES else HOLD if kind in SHARED else []
        if kind in PAGES:
            self.talking.add(session)
            needs = [*needs, ("Runtime.enable", {}),
                     ("Runtime.addBinding", {"name": self.token, "executionContextName": self.token}),
                     ("Page.addScriptToEvaluateOnNewDocument", self.script(f"{LEAVING}('{self.token}')"))]
        for method, params in (*self.lines.watch(session, kind), *needs, ("Target.setAutoAttach", WATCH)):
            number = self.client.post(method, params, session)
            self.client._pending[number] = None
            self.asked[number] = session, method

    def script(self, source):
        return dict(source=source, worldName=self.token, runImmediately=True)

    def tell(self, what):
        """Ask all the pages and frames there are, and those still to come, in one go for each tab."""
        script = self.script(f"self['{self.token}-']?.{what}")
        return {self.client.post("Page.addScriptToEvaluateOnNewDocument", script, session): session
                for session in self.talking & self.sessions}

    def watched(self):
        """Whether the browser confirmed that each tab is watched. One that closed needs nothing."""
        if self.unwatched and not self.started:
            raise Unwatched()
        for number, (session, method) in list(self.asked.items()):
            answer = self.client._pending[number]
            if answer is None and session in self.sessions:
                continue
            del self.asked[number], self.client._pending[number]
            # A script without a tab has no parts of its own to watch.
            wrong = answer and "error" in answer and method != "Target.setAutoAttach"
            if wrong and session in self.sessions and answer["error"].get("code") != -32001:
                raise Unwatched()
        return not self.asked and self.lines.ready() and (self.started or not self.lines.unsure())

    def hear(self, method, params, session):
        self.lines.hear(method, params, session)
        if session in self.workers and method.startswith("Network."):
            # The page tells of its workers' requests.
            return
        if method == "Target.attachedToTarget":
            info, child = params["targetInfo"], params["sessionId"]
            # This page is watched already, by the session that reads it.
            if info["targetId"] == self.target:
                return
            if info["type"] == "page":
                self.tabs.add(info["targetId"])
                if self.started:
                    self.opened[info["targetId"]] = child
                    self.inside.add(child)
                else:
                    self.elders |= {info["targetId"], child}
            if info["type"] == "service_worker":
                self.serving[child] = info["targetId"]
            for family_of in (self.own, self.inside, self.elders):
                if session in family_of:
                    family_of.add(child)
            self.lines.join(child, info, session, info["type"] in SHARED and origin(info["url"]) == self.site)
            self.watch(child, info["type"])
            if params["waitingForDebugger"]:
                self.lines.begin(child, info)
        elif method == "Target.detachedFromTarget":
            self.sessions.discard(params["sessionId"])
            self.last = self.arrived = time.monotonic()
            if params["sessionId"] in self.workers:
                self.working = self.last + WORKER_S
            self.called = None
            for frame in [frame for frame, (_, at) in self.coming.items() if at == params["sessionId"]]:
                del self.coming[frame]
        elif method == "Inspector.targetCrashed" and session in self.serving:
            # Chromium says so of a service worker that falls asleep, its own too. Asleep it sends nothing and answers
            # nothing. Once it wakes, all that it was told still counts, and its requests are asked about as before.
            self.sessions.discard(session)
            self.called = None
        elif method == "Inspector.targetReloadedAfterCrash" and session in self.serving:
            self.sessions.add(session)
        elif method == "Runtime.bindingCalled" and params["name"] == self.token:
            word, page = json.loads(params["payload"])
            self.pages.setdefault(page, session)
            if word == "later":
                # This browser sends for a page after it is gone, and asks nobody.
                self.unwatched = True
                self.lost = self.sent = self.lost or self.started
            if word == "gone":
                self.gone.add(page)
            self.here.add((word, page))
        elif method == "Page.frameNavigated":
            frame, self.going = params["frame"], False
            if self.ends(frame["loaderId"]):
                self.last = self.arrived = time.monotonic()
                self.called = None
            if (session == self.main and not frame.get("parentId") and frame["loaderId"] != self.loader
                    and origin(frame["url"]) != "null"):
                self.left = True
            if self.left and session == self.main:
                self.fresh.add(frame["loaderId"])
        elif method == "ServiceWorker.workerRegistrationUpdated":
            self.serves = {*(self.serves or ()), *(one["scopeURL"] for one in params["registrations"] if not one["isDeleted"])}
        elif method == "Page.javascriptDialogOpening":
            self.dialogs.add(session)
            if self.started and (self.stopped or not self.yes):
                self.cancel(session)
        elif method == "Page.javascriptDialogClosed":
            self.dialogs.discard(session)
        elif method == "Page.frameRequestedNavigation":
            asked = self.forms if params["reason"].startswith("formSubmission") else self.plain
            asked.add(params["url"].partition("#")[0])
            self.decide()
        elif method == "Network.requestWillBeSent":
            if params.get("redirectResponse"):
                self.answer(params["requestId"], params["redirectResponse"]["status"])
                if self.leads_on(params["requestId"]):
                    self.onward, self.final = (params["request"]["url"], session, params["requestId"]), None
            # Only what goes to a site: not what a page says to Pilot as it goes.
            sends = params["request"]["method"] not in READS and params["request"]["url"].startswith("http")
            if self.started and sends:
                self.last = time.monotonic()
                self.seen[params["requestId"]] = origin(params["request"]["url"])
                self.parts[params["requestId"]] = params["loaderId"]
        elif method == "Network.responseReceived":
            self.answer(params["requestId"], params["response"]["status"])
            self.going |= any(number == params["requestId"] for number, _ in self.coming.values())
        elif method == "Network.responseReceivedExtraInfo" and params["statusCode"] // 100 != 3:
            # The site did answer, also where the page may not read what: Chromium then tells it failed.
            if self.answers.get(params["requestId"]) == "failed":
                self.answers[params["requestId"]] = None
            self.answer(params["requestId"], params["statusCode"])
        elif method == "Network.webSocketFrameSent":
            # Chromium shows it once it left. A site could send a message, or anything, this way.
            self.frames += self.started
        elif method == "Network.loadingFailed":
            self.answer(params["requestId"], None)
            # Nothing arrives: the site had no page to give, it was a file, or another address took over.
            self.ends(params["requestId"])
            if params.get("blockedReason"):
                self.seen.pop(params["requestId"], None)
        elif method == "Fetch.requestPaused":
            request = params["request"]
            token, _, page = (request.get("postData") or "").partition("-")
            if token == self.token and request["url"].startswith("chrome-extension:"):
                self.gone.add(page)
                # What it sent just before may still be on its way here.
                self.last = self.arrived = time.monotonic()
                refused = dict(requestId=params["requestId"], errorReason="Aborted")
                self.client.post("Fetch.failRequest", refused, session)
                return
            # Only that very request, and once: where a site then passes it on to is asked about again.
            same = params.get("networkId"), request["method"], request["url"]
            if session is None and same in self.cleared and "redirectedRequestId" not in params:
                self.cleared.remove(same)
                self.passed.add(params["requestId"])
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
            if params.get("responseStatusCode") is not None or params.get("responseErrorReason"):
                self.answered(params, session)
                continue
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
                if session is not None and params.get("networkId"):
                    self.cleared.add((params["networkId"], params["request"]["method"], params["request"]["url"]))
                if page:
                    self.coming[params["frameId"]] = params["networkId"], session
                if self.started and self.yes and (form or params["request"]["method"] not in READS):
                    self.leaving.append((params, session))
                else:
                    self.client.post("Fetch.continueRequest", asked, session)
            else:
                self.refuse(asked, session)
        self.release()

    def refuse(self, asked, session):
        worker = self.serving.get(session)
        if not worker:
            self.client.post("Fetch.failRequest", dict(asked, errorReason="Aborted"), session)
            return
        # After a refusal Chromium would load this worker anew before every page of its site, which takes five
        # seconds or never ends. Ended, it takes along what it was about to send, and starts again when needed.
        if worker not in self.ended:
            self.client.post("Target.closeTarget", {"targetId": worker}, None)
        self.ended.setdefault(worker, []).append((asked, session))

    def ending(self):
        """The workers that were ended and are still there. Chromium does not say when one is not."""
        ending = self.ended.keys() & {self.serving[session] for session in self.serving.keys() & self.sessions}
        if ending:
            there = {one["targetId"] for one in self.client.call("Target.getTargets")["targetInfos"]}
            if ending - there:
                self.sessions -= {session for session, worker in self.serving.items() if worker in ending - there}
                self.called = None
        return ending

    def end_workers(self):
        """Its request is gone only once the worker is. One that does not end is refused like any other."""
        end = time.monotonic() + LEAVES_S
        while self.ending() and time.monotonic() < end:
            time.sleep(0.02)
        for worker in self.ending():
            for asked, session in self.ended[worker]:
                self.client.post("Fetch.failRequest", dict(asked, errorReason="Aborted"), session)

    def release(self):
        """Let go what a person said yes to, one at a time, each on a connection of its own."""
        if self.releasing or self.closing:
            return
        self.releasing = True
        try:
            while self.leaving:
                params, session = self.leaving[0]
                self.clear()
                self.fresh_connections.close_kept()
                self.clear()
                more = {}
                if isinstance(self.wire, Login) and self.wire.sent and self.wire.request == params["requestId"]:
                    more = dict(postData=self.wire.filled(params), interceptResponse=True)
                if isinstance(self.wire, Photo):
                    more = self.wire.filled()
                self.leaving.pop(0)
                self.sent = True
                self.answers[params.get("networkId")] = None
                if self.leads_on(params.get("networkId")):
                    self.went = origin(params["request"]["url"]), params["resourceType"] == "Document"
                self.until = max(self.until, time.monotonic() + ARRIVE_S)
                self.limit = max(self.limit, self.until + LEAVES_S)
                self.client.post("Fetch.continueRequest", dict(requestId=params["requestId"], **more), session)
        finally:
            self.releasing = False

    def answer(self, number, status):
        """The site answered, or never will: None is a request that came to nothing."""
        if number in self.answers and self.answers[number] is None:
            self.answers[number] = status or "failed"
        if status and status // 100 != 3 and self.leads_on(number):
            self.final = status

    def leads_on(self, number):
        """Whether this is the message that the card showed."""
        return isinstance(self.wire, (Draft, Photo)) and self.wire.found and number == self.wire.request

    def strayed(self):
        """The site took the message and sent the browser on. Only a good answer of that very site says that it went
        well, and not one that asks for a password: there the message may be lost, with who was signed in."""
        (url, session, number), (site, page) = self.onward, self.went
        if self.final not in range(200, 300) or not approved(origin(url), [site]):
            return True
        end = time.monotonic() + LEAVES_S
        while time.monotonic() < end:
            with contextlib.suppress(RuntimeError, TimeoutError):
                if not page:
                    return bool(PASSWORD.search(self.text_of(number, session)))
                state = self.client.call("Runtime.evaluate", {"expression": "document.readyState"}, session_id=session)
                if state["result"].get("value") == "complete":
                    return any(map(self.asks_password, (self.own | self.inside) & self.talking & self.sessions))
            time.sleep(0.05)
        return True

    def text_of(self, number, session):
        found = self.client.call("Network.getResponseBody", {"requestId": number}, session_id=session, timeout_s=2)
        return base64.b64decode(found["body"]).decode("utf-8", "replace") if found["base64Encoded"] else found["body"]

    def asks_password(self, session):
        """Whether a field for a password is in view on this page, or in a part of it."""
        rest = [self.client.call("DOM.getDocument", {"depth": -1, "pierce": True}, session_id=session)["root"]]
        while rest:
            node = rest.pop()
            rest += [*node.get("children", []), *node.get("shadowRoots", []), *filter(None, [node.get("contentDocument")])]
            said = node.get("attributes", [])
            if node["nodeName"] == "INPUT" and dict(zip(said[::2], said[1::2])).get("type", "").lower() == "password":
                # One that is not drawn has no place.
                with contextlib.suppress(RuntimeError):
                    self.client.call("DOM.getBoxModel", {"backendNodeId": node["backendNodeId"]}, session_id=session)
                    return True
        return False

    def refused(self):
        """Whether the site answered that it does not take the message."""
        return self.answers.get(self.wire.request) in range(400, 500)

    def answered(self, params, session):
        """The answer to a login, before the page can read it: it must not say the password back."""
        login, asked = self.wire, dict(requestId=params["requestId"])
        status = params.get("responseStatusCode") or 0
        told = json.dumps([[one["name"], one["value"]] for one in params.get("responseHeaders") or []])
        # These two make Chromium send the same login again to another address.
        good = 200 <= status < 500 and status not in (307, 308) and not login.told(told)
        if good and not 300 <= status < 400:
            try:
                found = self.client.call("Fetch.getResponseBody", asked, session_id=session, timeout_s=8)
                text = base64.b64decode(found["body"]).decode("utf-8", "replace") if found["base64Encoded"] else found["body"]
                good = not login.told(text)
            except (RuntimeError, TimeoutError):
                good = False
        login.answered = True
        if good:
            self.client.post("Fetch.continueRequest", asked, session)
        else:
            login.leaked = True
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
        site = origin(request["url"])
        writes = form or request["method"] not in READS
        wire = None
        if self.started and isinstance(self.wire, Login):
            wire = self.wire.judge(params, session)
            if self.wire.told(request["url"]):
                wire = "differs"
            if wire == "differs":
                self.held.append(site)
                self.stopped = True
                return False
        if not self.started or not writes:
            return True
        # Of what a page that is gone sends, only the browser still tells, and not under any number. A yes was
        # never meant for it.
        gone = self.yes and session is None and not params.get("networkId")
        # The page that says it is not there any more, and cannot say it again.
        last = self.yes and (self.going or gone) and not form
        passing = kind in ("Ping", "CSPViolationReport") or last
        # What was sent and then passed on to another site is not something of its own.
        whole = form or params.get("redirectedRequestId") in self.passed
        # A page that came after the gesture. A yes to a message or to a login says nothing of what it wants.
        later = not whole and self.parts.get(params.get("networkId")) in self.fresh
        if self.yes and approved(site, self.covered) and (self.submits or not form) and not passing and not (later and self.wire):
            elder = session in self.elders or params["frameId"] in self.elders
            if isinstance(self.wire, (Draft, Photo)):
                wire = "other" if elder else self.wire.judge(params, form)
                self.wire.after |= elder and self.wire.found
            # The yes to a login is for the one request that signs in, and for nothing the site does after it.
            if self.wire is None and not elder or wire == "send":
                return True
            self.stopped = True
            if wire == "differs":
                self.picture(params, session, form)
            (self.held if wire == "differs" else self.aside).append(site)
            return False
        # Telling another company about a visit is no reason to ask a person. Nor can they be asked for a page that
        # came after the gesture: it goes without.
        known = approved(site, [*self.sites, *self.covered]) or family(site) == family(self.site)
        if (not known or last or later) and not whole:
            ours = self.own_words.within(params)
            self.newer |= later and (ours or known)
            if ours:
                self.beside(site)
                if later and isinstance(self.wire, (Draft, Photo)):
                    # Then it may be the rest of the message.
                    self.wire.after |= self.wire.found
            else:
                self.aside.append(site)
            return False
        # The yes was not for this one. On a site of the job it may be a count, or what really deletes something.
        if self.yes and passing and not whole:
            self.stopped = True
            self.aside.append(site)
            return False
        self.held.append(site)
        self.stopped = True
        if isinstance(self.wire, (Draft, Photo)):
            # Such as the message itself, that its site wants passed on to another one.
            self.wire.after |= self.wire.found
        if self.draft and not self.yes and self.draft.judge(params, form, asks=True) != "other":
            self.picture(params, session, form)
        return False

    def beside(self, site):
        """Something of this job, or that nobody can read, was about to leave where nobody was asked about. The page
        cannot stay: it would say it again. What the yes was for may still have gone well."""
        self.stopped = self.ours = True
        (self.aside if self.yes else self.held).append(site)

    def gone_for_good(self):
        """Whether the page, opened again, would at once send what was stopped, and nobody would look then."""
        return self.newer or self.ours and self.own_words.says(self.back or "")

    def shows(self):
        """Whether the card showed a message, or a request, and the yes is for that."""
        return isinstance(self.wire, Photo) or isinstance(self.wire, Draft) and not self.wire.bare

    def stop_line(self, site, later):
        """The page was about to say something to this site on a line it keeps open."""
        if self.lines.talks:
            # Another tab, that nobody was asked about. The one that was goes on.
            self.aside.append(site)
            return
        # A yes to a message or to a login is for that request, and nobody can read here whether this is it.
        asks = not later and not self.shows() and not isinstance(self.wire, Login)
        if isinstance(self.wire, (Draft, Photo)):
            self.wire.after |= self.wire.found
        # What it could not say it would say again, as with a request. Nobody can read whether it is of this job.
        self.stopped |= not later
        self.lines.held += bool(asks)
        (self.held if asks else self.aside).append(site)

    def picture(self, params, session, form):
        """Keep what was just read, when all of it can be shown and this very page sent it."""
        whole = self.draft and self.draft.whole and not params.get("redirectedRequestId")
        mine = session in self.serving or params["frameId"] == self.frame or form and params["frameId"] in self.tabs
        if self.photo is None and whole and mine:
            self.photo = Photo.of(params, form, self.draft.on_paper(params))
            self.adds = self.draft.adds

    def hush(self, sessions):
        """No script of these begins any more, and none is left in the middle of a call: see `Lines.gone`."""
        for session in sessions:
            self.client.call("Emulation.setScriptExecutionDisabled", {"value": True}, session_id=session, timeout_s=2)
        self.lines.rest()

    def cancel(self, session):
        """The rest of the page's script waits behind its question, and would run once nobody holds it any more.
        Cancel is the only answer that asks for nothing."""
        self.client.post("Page.handleJavaScriptDialog", {"accept": False}, session)

    def end(self):
        """The one rule for a page that Pilot stopped, whatever the gesture: it is closed, since it would try again
        what did not leave. Leaving the gate does it as well, for whoever forgets. False when it may still be there."""
        if self.stopped and self.shutdown is None:
            self.shutdown = self.shut()
        return self.shutdown is not False

    def shut(self):
        """Close the page and all that works for it, so that nothing of it tries again unseen."""
        try:
            self.back = page_secrets.main_frame(self.client, self.main)["url"]
            for session in self.dialogs & self.sessions:
                self.cancel(session)
            # First of all, so that no script of it can open one more tab while the others close.
            self.hush(self.own & self.talking & self.sessions)
            self.close_opened()
            sites = {self.site, *self.held}
            for one in self.client.call("Target.getTargets", {"filter": [{"type": "shared_worker"}]})["targetInfos"]:
                if origin(one["url"]) in sites:
                    self.client.call("Target.closeTarget", {"targetId": one["targetId"]})
            # The browser itself wakes a service worker, with no page open, to send what did not leave.
            self.client.call("ServiceWorker.enable", session_id=self.main)
            end = time.monotonic() + LEAVES_S
            while self.serves is None:
                if time.monotonic() >= end:
                    return False
                self.client.call("Browser.getVersion")
                time.sleep(0.02)
            for scope in self.serves:
                if origin(scope) in sites:
                    self.client.call("ServiceWorker.unregister", {"scopeURL": scope}, session_id=self.main)
            # What the page asked for last may not be on hold yet. Closed now, nobody would know that it stayed.
            end = time.monotonic() + ASKED_S
            while not self.paused.issuperset(self.seen) and time.monotonic() < end:
                self.client.call("Browser.getVersion")
                time.sleep(0.02)
            self.tell("begin()")
            self.client.call("Page.navigate", {"url": BLANK}, session_id=self.main, timeout_s=5)
            # What each part of it sends as it goes away is held, and waited for: that runs with the scripts
            # turned off just the same.
            self.settle()
            self.client.call("Network.clearBrowserCache", session_id=self.main)
            return page_secrets.main_frame(self.client, self.main)["url"] == BLANK
        except (RuntimeError, TimeoutError):
            return False

    def outcome(self, done, sure=True):
        """How a step ended, whatever the step was. This is the only place that says it, and has one rule: when nobody
        can tell how one part of it went, nobody can tell how it went. `sure`: what only that step can know."""
        loose = done == "part" or not sure
        # Nobody knows what came of it, so the page may not go on either.
        self.stopped |= self.yes and (loose or self.slipped())
        # From here on nothing of a page that was stopped can try again, whatever a person answers and whenever.
        loose |= not self.end()
        # The last time that anybody listens to the browser. What is read after it is all from the same moment.
        loose |= self.lines.slipped()
        loose |= self.unclear()
        found, after = bool(self.message() and self.message().found), self.twice()
        done = "held" if self.held else done
        # What stayed and what left cannot both be the whole story.
        doubt = loose or after or done == "held" and (self.sent or bool(self.lines.spoke) or found)
        aside, told = self.aside, {}
        if found and after and not loose and self.answers.get(self.wire.request) in range(200, 400):
            # The message surely left, and only what the page wanted to send after it stayed.
            aside, told = aside + self.held, dict(sent=True, halfway=True)
        elif found:
            told = {"refused" if self.refused() and not doubt else "sent": True}
        if aside:
            told["aside"] = sorted(set(aside))[:5]
        if self.lines.unheard:
            # A page that came after the gesture spoke on a connection it keeps open, or tried to.
            told["unheard"] = True
        return dict(told, ok=True, done="part" if doubt else done)

    def message(self):
        return self.wire if isinstance(self.wire, (Draft, Photo)) else None

    def twice(self):
        """Who sends something more once the message left may be sending the message in two parts."""
        return bool(self.message() and self.message().after)

    def slipped(self):
        """Whether anything is in doubt so far."""
        return self.lines.slipped() or self.unclear() or self.twice()

    def unclear(self):
        """Whether nobody knows what came of it: a page never arrived, or something left that could not be held."""
        unanswered = any(one is None or one == "failed" or one >= 500 for one in self.answers.values())
        # What a page says on a line it keeps open cannot be held: a message may have left that way.
        draft = self.message()
        aloud = draft and (self.astray or not draft.found and self.frames and not self.lines.talks)
        return bool(self.lost or unanswered or aloud or any(number not in self.paused for number in self.seen))

    def refuse_unread(self, request):
        """Too large to read whose it is, so every tab is told to stop it."""
        for session in (None, *self.sessions):
            self.client.post("Fetch.failRequest", dict(requestId=request, errorReason="Aborted"), session)
        self.held.append(self.site)
        # What it could not send it would send again, as with any other.
        self.stopped = True
        # A second yes would end the same way, so there is nothing left to ask.
        self.sent = self.sent or self.yes

    def settle(self):
        """Wait until the page has sent nothing new for a moment, and what was on its way is there."""
        self.last = start = time.monotonic()
        self.called, self.limit = None, max(self.until, start) + LEAVES_S
        self.quiet(start, self.until)
        if self.coming:
            # Let go now, the page would still be replaced later, with nobody to hold what it sends then.
            # Its site was asked already, so what came of that is not known.
            self.sent = self.lost = True
            # A frame of another site stops only along with the page around it.
            for session in {self.main, *(session for _, session in self.coming.values())} & self.sessions:
                with contextlib.suppress(RuntimeError):
                    self.client.call("Page.stopLoading", session_id=session)
            self.quiet(start, time.monotonic() + STOP_S)
        self.decide(all_of_them=True)
        self.watched()
        self.settled = True
        if self.onward and self.astray is None and not self.closing:
            self.astray = self.strayed()
            self.decide(all_of_them=True)

    def quiet(self, start, until):
        while True:
            now = time.monotonic()
            still = now >= min(self.last + QUIET_S, max(start, self.arrived) + MOST_S)
            until = max(until, self.until) if not self.lost else until
            waits = self.coming or None in self.answers.values()
            still = self.lines.settled() and still or now >= until + LEAVES_S
            if still and (now >= until if waits else self.all_said(now)):
                return
            self.client.call("Browser.getVersion")
            self.decide()
            time.sleep(self.lines.pause())

    def all_said(self, now):
        """Whether each page is still there or said that it is gone. The wait for that ends with a doubt."""
        if self.lost:
            return True
        if now >= self.limit:
            self.sent = self.lost = True
            return True
        if self.called is None:
            self.word, self.called = secrets.token_hex(4), now
            self.calls = self.tell(f"say('{self.word}')")
            # A worker only has to be free again: what it was given to do, it did.
            for session in self.sessions - self.talking:
                self.calls[self.client.post("Runtime.evaluate", {"expression": "0"}, session)] = session
            for number in self.calls:
                self.client._pending[number] = None
            return False
        if now < self.working or self.ending():
            return False
        for number, session in list(self.calls.items()):
            # One that is busy answers late: it may well be one of its frames that is going away.
            if self.client._pending[number] is not None or session not in self.sessions:
                del self.calls[number], self.client._pending[number]
                self.called = now
                if session not in self.talking:
                    # What it sent just before may still be on its way here.
                    self.last = self.arrived = now
        if not self.unheard() and self.talking.issuperset(self.calls.values()):
            return True
        if not self.calls and now >= self.called + LEAVES_S:
            self.sent = self.lost = True
            return True
        return False

    def unheard(self):
        """Pages that may still be busy with going away."""
        left, free = set(), set()
        for page, session in self.pages.items():
            if (self.word, page) in self.here:
                free.add(session)
            # A frame shares one thread with the page around it, which is older: that one is not busy any more.
            elif page not in self.gone and session not in free:
                left.add(page)
        return left

    def close_opened(self):
        """What the gesture opened goes with it when it is held: asked again, it opens once."""
        # What comes while these close is closed next. A page that never ends opening more is not known to be gone.
        for _ in range(MOST_TABS):
            if not self.opened:
                return
            self.close_these()
        self.sent = self.sent or bool(self.opened)

    def close_these(self):
        # A page that was written anew by a script lost everything that listened, also what tells that it is gone.
        self.tell("begin()")
        with contextlib.suppress(RuntimeError, TimeoutError):
            self.hush(self.inside & self.talking & self.sessions)
        closing = dict(self.opened)
        for session in closing.values():
            # What a page sends while its tab is closed can no longer be held, so the tab is emptied first.
            # One that cannot be emptied is closed all the same: left open, it would go on sending. What it
            # sends then nobody sees, so the outcome is not known.
            try:
                self.client.call("Page.navigate", {"url": BLANK}, session_id=session, timeout_s=WATCHED_S)
            except (RuntimeError, TimeoutError) as error:
                self.sent = self.sent or CLOSED not in str(error)
        self.settle()
        for target in closing:
            with contextlib.suppress(RuntimeError):
                self.client.call("Target.closeTarget", {"targetId": target})
            del self.opened[target]

    def __exit__(self, wrong=None, *_):
        # Leaving lets go of every request still held: hear them all first, also on the way out.
        self.closing = True
        try:
            if self.settled or not self.started:
                self.client.call("Browser.getVersion")
            else:
                self.settle()
            self.decide(all_of_them=True)
            for params, session in self.leaving:
                self.refuse(dict(requestId=params["requestId"]), session)
            if self.leaving:
                self.client.call("Browser.getVersion")
            if self.started and wrong and wrong is not Dialog and (self.sent or self.leaving):
                self.stopped = True
            self.end()
            self.end_workers()
            self.tell("stop()")
        finally:
            with contextlib.suppress(RuntimeError, TimeoutError):
                self.lines.close()
            if self.fresh_connections:
                self.fresh_connections.__exit__()
            self.client.gate = None
