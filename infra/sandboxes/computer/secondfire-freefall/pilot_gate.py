"""Nothing that can change something leaves the browser without a person's yes, from the first gesture of a job to
its end.

Reading a page never tells everything its scripts will do. So Chromium itself asks about each request. One rule
for every tab, old or new, however its page got there: a form, or a request that can change something, leaves only
for the site that a person read on the card of this very action. Requests that only read go on. Between two gestures
nothing has a yes. What Chromium shows but cannot hold, such as a request of a shared worker, is told apart as sent.
"""
import base64
import contextlib
import json
import re
import secrets
import select
import threading
import time
from urllib.parse import urlsplit

import page_secrets
from pilot_draft import Draft
from pilot_lines import Lines
from pilot_hand import Hand
from pilot_own import Own
from pilot_send import FreshConnections, Login

READS = ("GET", "HEAD", "OPTIONS")
BLANK = "about:blank"
# What a site asks the browser to do later, also with no page of it open. Nobody could hold that.
LATER = ("background-sync", "periodic-background-sync", "background-fetch")
# How long the browser may take to say what a site still wants to send later.
TAGS_S = 2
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
# How many times pages are closed, when closing them brings more.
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


class Leaving(Exception):
    """The page waits for a yes to go to the next one, and answers nothing before."""


class Changed(Exception):
    """The page is no longer what was read. Nothing reached it."""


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

    def __init__(self, url, beat=lambda: None):
        super().__init__(url)
        # `beat`: says that somebody is still here, each time that the browser is asked something.
        # `reads`: the tab whose page is asked something just now.
        self._then, self.beat, self.reads = {}, beat, None

    def call(self, *args, **more):
        self.beat()
        if STOP.is_set() and not (self.gate and self.gate.closing):
            raise Stopped()
        return super().call(*args, **more)

    def listen(self, seconds):
        """Hear what the browser says, without asking it anything. Waits for the first word at most this long."""
        self.beat()
        while self._buf or select.select([self._sock], [], [], seconds)[0]:
            self._sock.settimeout(10)
            message, seconds = json.loads(self._read_frame()), 0
            if not isinstance(message, dict):
                continue
            if message.get("id") in self._pending:
                self._pending[message["id"]] = message
            elif message.get("method"):
                self._handle_event(message)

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
        return frame

    def _handle_event(self, message):
        if self.gate:
            self.gate.hear(message.get("method"), message.get("params") or {}, message.get("sessionId"))
            if self.reads and self.gate.leaves(self.reads):
                raise Leaving()
        if message.get("method") == "Page.javascriptDialogOpening" and (
                not self.gate or self.gate.active and not self.gate.closing and not self.gate.stopped):
            raise Dialog()
        super()._handle_event(message)

    def _skipped_event(self, head):
        super()._skipped_event(head)
        found = re.match(rb'\{"method":"Fetch\.requestPaused","params":\{"requestId":"([^"]+)"', head)
        if self.gate and found:
            self.gate.refuse_unread(found.group(1).decode())


class Gate:
    """All that the browser sends, from the first gesture of a job to its end, and one gesture at a time in it.

    `gesture` says what the next one may let out. `yes` is a person's own yes to it, `submits` one to sending a form.
    `leads` is the other site that the card of this action showed, if any. `link` is the whole address
    of the link under the gesture. `wire` is what that card said would leave: a draft, a saved login, or the request
    in hand. `draft` reads what a press without a yes tries to send, for the card that will ask about it.
    `talks`: that card said that the page speaks on a connection it keeps open. `own` knows what is of this job.
    `clear` raises when nothing may leave any more: a Stop, a person at the screen, the time that is over.
    """

    def __init__(self, client):
        self.client = client
        # `holding`: since the first gesture, for good. `during`: from the moment of a gesture until it ended.
        self.holding = self.during = self.closing = self.unwatched = False
        # `active`: a step is at work, and a question of a page is in its way. `over`: the job is, so nobody answers one.
        self.active = self.opened_once = self.over = False
        # What happened between the gesture before and this one.
        self.earlier = {}
        self.fresh_connections, self.releasing = None, False
        # The session that watches each page there is, the page each session is a part of, and its site. A second
        # session on a page is of whoever reads it: that one watches nothing.
        self.at, self.root, self.sites_of, self.readers = {}, {}, {}, set()
        self.sessions, self.asked = set(), {}
        # Pages on their way, by the frame they go to. What the page before them sends as it goes away,
        # it sends when they arrive, however long that takes.
        self.coming, self.arrived, self.until = {}, 0, 0
        # Which part of a page each request is from.
        self.parts = {}
        # How each address of a frame inside a page was asked for.
        self.forms, self.plain = set(), set()
        self.waiting, self.passed = [], set()
        # What a tab let go. The whole browser asks about it once more.
        self.cleared = set()
        # The pages and frames there are, those that said they are gone, and those that answered the last call.
        self.token = "p" + secrets.token_hex(12)
        self.pages, self.gone, self.here, self.calls, self.told = {}, set(), set(), {}, []
        # Workers do not go with their page at once, and may still send what they are busy with.
        self.workers, self.working = set(), 0
        # The site's service workers, and what those that had to be ended were about to send.
        self.serving, self.ended = {}, {}
        self.talking, self.word, self.called, self.limit = set(), "", None, 0
        self.last = time.monotonic()
        # Everything Chromium says it sent that can change something, and what it asked about first.
        self.seen, self.paused = {}, set()
        # Pages that stand still behind a question of their own, and the scopes of the service workers there are.
        self.dialogs, self.serves = set(), None
        # Where something was stopped, by page and by site: it would try again, so it is closed at the end.
        self.stuck, self.stuck_sites = {}, set()
        # What was stopped after a gesture ended, and whether something may have left then.
        self.late, self.leaked = [], False
        # The one request that waits for a yes, and why the last one can not have it any more.
        self.hand, self.void = None, None
        self.lines = Lines(self)
        self.nothing_yet()

    def nothing_yet(self, page=None, yes=False, submits=False, leads=None, link=None, wire=None, clear=None, draft=None, own=None):
        """How a gesture begins."""
        self.site, self.sites, self.loader = (origin(page.url), page.sites, page.loader) if page else ("null", [], None)
        self.target, self.frame = (page.target, page.frame) if page else (None, None)
        self.main = self.at.get(self.target)
        self.yes, self.submits, self.wire, self.clear = yes, submits, wire, clear or (lambda: None)
        # What a yes lets go waits here for its own turn. Then the site must answer to it.
        self.leaving, self.answers = [], {}
        self.covered = [self.site, *([leads] if leads else [])]
        self.settled = self.left = False
        # Only the pressed link says where a tab may go: a script that sends one to an address with a question
        # mark can put anything there, or make the site do something.
        self.link = link
        # The other tabs that were there before the gesture, with all that is in them. No yes is for them.
        self.elders = self.at.keys() - {self.target}
        self.opened = {}
        # The parts of the page that came after the gesture.
        self.fresh = set()
        # Where what was held was going. `aside` is what the gesture can do without.
        self.held, self.aside, self.sent, self.lost = [], [], False, False
        # Whether a request of its own was stopped, and what reads the one that a person may be asked about.
        self.own_words = own or Own()
        self.stopped, self.draft = False, draft or (wire if isinstance(wire, Draft) else None)
        self.frames = 0
        # The next page is there, and the one before it says its last words.
        self.going = False
        # Where the site sent the browser after it took the message, with the last answer there. `astray`: not to
        # a page that says it went well.
        self.went, self.onward, self.final, self.astray = None, None, None, None
        self.coming, self.until = {}, 0

    # -------------------------------------------------------------------------------- as long as the job
    def open(self):
        """Watch every tab there is, and every one to come."""
        if self.opened_once:
            return
        self.opened_once = True
        self.fresh_connections = FreshConnections(self.client).__enter__()
        self.lines.open()
        self.client.gate = self
        # Chromium keeps what a site asks for later, and does it when it likes. It goes back to what it was by itself,
        # as soon as nobody is here any more.
        for name in LATER:
            self.client.call("Browser.setPermission", {"permission": {"name": name}, "setting": "denied"})
        # The browser asks as well, after the page: a frame of another site is not watched any more once the
        # page around it goes away, and sends just then. First, since pages take it on as they are watched.
        self.client.call(*HOLD[0])
        everywhere = [{"type": kind} for kind in ("page", *SHARED)]
        self.client.call("Target.setAutoAttach", {**WATCH, "filter": everywhere})
        self.all_watched()
        # A page the browser kept whole for the Back button would wake up as it was before it was
        # watched, and send. With the browser's cache those go too: Back loads the page again.
        self.client.call("Network.clearBrowserCache", session_id=self.fresh_connections.session)

    def all_watched(self):
        # A page can make another tab, or a script that lives without one, send for it.
        end = time.monotonic() + WATCHED_S
        while not self.watched():
            if time.monotonic() >= end:
                raise Unwatched()
            self.client.call("Browser.getVersion")

    @contextlib.contextmanager
    def gesture(self, page, talks=False, **how):
        """One gesture. Nothing of the browser is its fault before `start`, and nothing has its yes once it ended."""
        wrong = None
        try:
            self.begin(page, talks, **how)
            yield self
        except BaseException as error:
            wrong = error
            raise
        finally:
            self.rest(wrong)

    def begin(self, page, talks, **how):
        self.client.call("Browser.getVersion")
        self.decide(all_of_them=True)
        self.earlier = {**self.earlier, **self.between()}
        self.nothing_yet(page, **how)
        if self.hand is not self.wire:
            self.drop("refused")
        if self.main not in self.sessions:
            raise Unwatched()
        self.lines.begin(talks)
        self.all_watched()
        # Whoever is there says so again: a page that went without a word is nobody to wait for.
        self.pages, self.gone, self.here = {page: session for page, session in self.pages.items() if self.silent(session)}, set(), set()
        self.untell()
        asked = {number: session for number, session in self.tell("begin()").items() if not self.silent(session)}
        self.client._pending.update(dict.fromkeys(asked))
        end = time.monotonic() + WATCHED_S
        while any(self.client._pending[number] is None and session in self.sessions for number, session in asked.items()):
            if time.monotonic() >= end:
                raise Unwatched()
            self.client.call("Browser.getVersion")
        for number in asked:
            del self.client._pending[number]

    def leaks(self):
        """Whether anything left while nobody was at work."""
        self.leaked |= self.holding and (self.lines.leaked() or any(number not in self.paused for number in self.seen))
        self.seen = {}

    def between(self):
        """What was stopped, or left, since the gesture before. It is told once."""
        self.leaks()
        late, leaked, self.late, self.leaked = sorted(set(self.late))[:5], self.leaked, [], False
        return {**({"late": late} if late else {}), **({"leaked": True} if leaked else {})}

    def told_before(self):
        earlier, self.earlier = self.earlier, {}
        return earlier

    @property
    def restless(self):
        """Something waits for a moment to pass."""
        return bool(self.waiting or self.lines.offline or not self.lines.ready())

    def start(self):
        """From here on, what the browser sends is the gesture's."""
        self.holding = self.during = True
        self.until = time.monotonic() + ARRIVE_S

    @contextlib.contextmanager
    def opening(self, target, url):
        """The page of a yes to its connections opens again, and may talk on them from the start."""
        self.nothing_yet()
        self.link, self.target = url.partition("#")[0], target
        self.stuck.pop(target, None)
        self.lines.begin(talks=True)
        try:
            yield
        finally:
            self.lines.rests()

    def rest(self, wrong=None):
        """The gesture is over. Whatever it asked for is heard first, also on the way out."""
        self.closing = True
        try:
            if self.during:
                if not self.settled:
                    self.settle()
                self.client.call("Browser.getVersion")
                self.decide(all_of_them=True)
                for params, session in self.leaving:
                    self.refuse(dict(requestId=params["requestId"]), session)
                # Stopped halfway, nobody knows what the page still does.
                if wrong and (self.sent or self.leaving or not isinstance(wrong, (Changed, Dialog))):
                    self.mark(self.main)
                self.leaving = []
                if wrong:
                    self.drop("refused")
                self.end_workers()
            self.untell()
        finally:
            self.closing = self.during = False
            self.lines.rests()

    def turn(self, seconds=0):
        """Between two gestures: hear what comes, and stop it."""
        self.client.listen(min(seconds, 0.05) if self.restless else seconds)
        self.decide()
        self.lines.turn()
        self.lines.online()
        try:
            self.watched()
        except Unwatched:
            self.unwatched = True
        if self.hand and time.time() >= self.hand.expires:
            self.drop("expired")

    def leaves(self, target):
        return bool(self.hand) and self.hand.leaves == target

    @staticmethod
    def site_of(url, opener):
        """An empty page is of the site that opened it."""
        site = origin(url)
        return opener or site if site == "null" else site

    def silent(self, session):
        """This page goes as soon as a person says yes, and says nothing before."""
        return bool(self.hand) and self.hand.leaves is not None and self.at.get(self.hand.leaves) == session

    def elder(self, session, frame=None):
        return self.root.get(session) in self.elders or frame in self.elders

    def of(self, *targets):
        """Every session of these pages."""
        return {session for session in self.sessions if self.root.get(session) in targets}

    def mark(self, session, frame=None):
        """Something was stopped here. What a page could not send it sends again when it can."""
        target = self.root.get(session) or (frame if frame in self.at else None)
        if target is None and session in self.sites_of:
            self.stuck_sites.add(self.sites_of[session])
            if self.sites_of[session] != self.sites_of.get(self.target):
                return
            # A worker that lives without a page. The page of the job is the one that would ask it again.
        # What only the browser still tells is of a page that is gone, or going.
        target = target if target in self.at else self.target
        self.stuck.setdefault(target, set()).add(self.sites_of.get(target, "null"))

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

        def kept(session):
            return lambda reply: self.told.append((session, reply.get("result", {}).get("identifier")))

        return {self.client.post("Page.addScriptToEvaluateOnNewDocument", script, session, kept(session)): session
                for session in self.talking & self.sessions}

    def untell(self):
        """Pages that come later need not hear what was asked before."""
        told, self.told = self.told, []
        for session, script in told:
            if script and session in self.sessions:
                self.client.post("Page.removeScriptToEvaluateOnNewDocument", {"identifier": script}, session)

    def watched(self):
        """Whether the browser confirmed that each tab is watched. One that closed needs nothing."""
        if self.unwatched and not self.during:
            raise Unwatched()
        waits = False
        for number, (session, method) in list(self.asked.items()):
            answer = self.client._pending[number]
            if answer is None and session in self.sessions:
                # A tab that waits for a yes to open at all answers once it does, before any script of it runs.
                waits |= not self.silent(session)
                continue
            del self.asked[number], self.client._pending[number]
            # A script without a tab has no parts of its own to watch.
            wrong = answer and "error" in answer and method != "Target.setAutoAttach"
            if wrong and session in self.sessions and answer["error"].get("code") != -32001:
                raise Unwatched()
        return not waits and self.lines.ready() and (self.during or not self.lines.unsure())

    def hear(self, method, params, session):
        if session in self.readers:
            if method == "Target.attachedToTarget":
                self.readers.add(params["sessionId"])
            return
        if method == "Target.attachedToTarget" and self.at.get(params["targetInfo"]["targetId"]) in self.sessions:
            self.readers.add(params["sessionId"])
            return
        if method == "Target.detachedFromTarget" and params["sessionId"] in self.readers:
            self.readers.discard(params["sessionId"])
            return
        self.lines.hear(method, params, session)
        if session in self.workers and method.startswith("Network."):
            # The page tells of its workers' requests.
            return
        if method == "Target.attachedToTarget":
            info, child = params["targetInfo"], params["sessionId"]
            target = info["targetId"]
            if info["type"] == "page":
                self.at[target], self.root[child] = child, target
                self.sites_of[target] = self.site_of(info["url"], self.sites_of.get(info.get("openerId")))
                if self.during:
                    self.opened[target] = child
                elif self.target is not None:
                    self.elders |= {target}
            elif info["type"] in SHARED:
                self.sites_of[child] = origin(info["url"])
            else:
                self.root[child] = self.root.get(session)
            if info["type"] == "service_worker":
                self.serving[child] = target
            self.lines.join(child, info, session)
            self.watch(child, info["type"])
            if params["waitingForDebugger"]:
                self.lines.wake(child, info)
        elif method == "Target.detachedFromTarget":
            self.sessions.discard(params["sessionId"])
            if self.hand and (self.hand.session == params["sessionId"] or self.silent(params["sessionId"])):
                self.hand.over = "moved"
            for target in [target for target, at in self.at.items() if at == params["sessionId"]]:
                del self.at[target]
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
                self.lost = self.sent = self.lost or self.during
            if word == "gone":
                self.gone.add(page)
            self.here.add((word, page))
        elif method == "Page.frameNavigated":
            frame, self.going = params["frame"], False
            if session in self.at.values() and not frame.get("parentId"):
                self.sites_of[self.root.get(session)] = self.site_of(frame["url"], origin(frame.get("securityOrigin", "")))
            if self.ends(frame["loaderId"]):
                self.last = self.arrived = time.monotonic()
                self.called = None
            if (session == self.main and not frame.get("parentId") and frame["loaderId"] != self.loader
                    and origin(frame["url"]) != "null"):
                self.left = True
            if self.left and session == self.main:
                self.fresh.add(frame["loaderId"])
            if self.hand and self.hand.page and session == self.at.get(self.hand.page.target) and not frame.get("parentId"):
                self.hand.over = "moved"
        elif method == "ServiceWorker.workerRegistrationUpdated":
            self.serves = dict(self.serves or {}, **{one["scopeURL"]: not one["isDeleted"] for one in params["registrations"]})
        elif method == "Page.javascriptDialogOpening":
            self.dialogs.add(session)
            if self.over or self.during and (self.stopped or not self.yes):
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
            if self.holding and sends:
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
            self.frames += self.during
        elif method == "Network.loadingFailed":
            self.answer(params["requestId"], None)
            if self.hand and self.hand.request == params["requestId"] and not self.hand.found:
                # The page gave it up.
                self.hand.over = "moved"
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
            allowed = self.allows(params, session, form)
            if self.hand and self.hand.params is params:
                continue
            if allowed:
                self.passed.add(params["requestId"])
                if session is not None and params.get("networkId"):
                    self.cleared.add((params["networkId"], params["request"]["method"], params["request"]["url"]))
                if page:
                    self.coming[params["frameId"]] = params["networkId"], session
                if self.during and self.yes and (form or params["request"]["method"] not in READS):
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

    def let_go(self, hand):
        """The request in hand, as the page made it, once. False when it is not there any more: then it did not leave."""
        params, number = hand.params, hand.request
        self.clear()
        self.fresh_connections.close_kept()
        self.clear()
        self.hand = None
        if hand.over:
            self.void = hand.over
            return False
        if hand.session is not None and number:
            self.cleared.add((number, params["request"]["method"], hand.url))
        self.passed.add(params["requestId"])
        hand.found = self.sent = True
        self.answers[number] = None
        self.went = origin(hand.url), params["resourceType"] == "Document"
        if self.went[1] and hand.session is not None:
            self.coming[params["frameId"]] = number, hand.session
        self.until = max(self.until, time.monotonic() + ARRIVE_S)
        self.limit = max(self.limit, self.until + LEAVES_S)
        try:
            self.client.call("Fetch.continueRequest", dict(requestId=params["requestId"], **hand.filled()), session_id=hand.session)
        except RuntimeError as error:
            if not str(error).startswith("Fetch.continueRequest failed"):
                raise
            self.void, hand.found, self.sent = "moved", False, False
            self.answers.pop(number)
            self.coming.pop(params["frameId"], None)
            return False
        return True

    def drop(self, why):
        """Nobody can say yes to it any more."""
        hand, self.hand = self.hand, None
        if hand:
            self.void = hand.over = hand.over or why
            self.mark(hand.session, hand.params["frameId"])
            self.refuse(dict(requestId=hand.params["requestId"]), hand.session)

    def answer(self, number, status):
        """The site answered, or never will: None is a request that came to nothing."""
        if number in self.answers and self.answers[number] is None:
            self.answers[number] = status or "failed"
        if status and status // 100 != 3 and self.leads_on(number):
            self.final = status

    def leads_on(self, number):
        """Whether this is the message that the card showed."""
        return isinstance(self.wire, (Draft, Hand)) and self.wire.found and number == self.wire.request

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
                    return any(map(self.asks_password, self.of(self.target, *self.opened) & self.talking))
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
        return reads or not self.left or not self.during or session != self.main or params.get("networkId") in self.parts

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
        if ("?" not in request["url"] or request["url"] == self.link or not self.holding
                or params.get("redirectedRequestId") in self.passed):
            return False
        if params["frameId"] in self.at:
            return True
        if request["url"] in self.plain:
            return False
        return True if late else None

    def allows(self, params, session, form):
        """Whether it goes on. What may wait for a yes is in `hand` instead."""
        request, kind = params["request"], params["resourceType"]
        site = origin(request["url"])
        writes = form or request["method"] not in READS
        # What was sent and then passed on to another site is not something of its own.
        whole = form or params.get("redirectedRequestId") in self.passed
        known = approved(site, [*self.sites, *self.covered]) or family(site) == family(self.site)
        wire = None
        if self.during and isinstance(self.wire, Login):
            wire = self.wire.judge(params, session)
            if self.wire.told(request["url"]):
                wire = "differs"
            if wire == "differs":
                self.held.append(site)
                self.stop(params, session)
                return False
        if not self.holding or not writes:
            return True
        if not self.during:
            # Nobody is at work, so nobody is asked.
            if known or whole or self.own_words.within(params):
                self.late.append(site)
                self.mark(session, params["frameId"])
            return False
        # Of what a page that is gone sends, only the browser still tells, and not under any number. A yes was
        # never meant for it.
        gone = self.yes and session is None and not params.get("networkId")
        # The page that says it is not there any more, and cannot say it again.
        last = self.yes and (self.going or gone) and not form
        passing = kind in ("Ping", "CSPViolationReport") or last
        # A page that came after the gesture. A yes to a message or to a login says nothing of what it wants.
        later = not whole and self.parts.get(params.get("networkId")) in self.fresh
        if self.yes and approved(site, self.covered) and (self.submits or not form) and not passing and not (later and self.wire):
            elder = self.elder(session, params["frameId"])
            if isinstance(self.wire, (Draft, Hand)):
                wire = "other" if elder else self.wire.judge(params, form)
                self.wire.after |= elder and self.wire.found and isinstance(self.wire, Draft)
            # The yes to a login is for the one request that signs in, and for nothing the site does after it.
            if self.wire is None and not elder or wire == "send":
                return True
            if wire == "differs" and self.take(params, session, form):
                return False
            (self.held if wire == "differs" else self.aside).append(site)
            self.stop(params, session)
            return False
        # Telling another company about a visit is no reason to ask a person. Nor can they be asked for a page that
        # came after the gesture, or for a word it says in passing: it goes without.
        if (not known or last or later or passing) and not whole:
            if known or self.own_words.within(params):
                self.stop(params, session)
                if later and isinstance(self.wire, Draft):
                    # Then it may be the rest of the message.
                    self.wire.after |= self.wire.found
            self.aside.append(site)
            return False
        if isinstance(self.wire, (Draft, Hand)):
            # Such as the message itself, that its site wants passed on to another one.
            self.wire.after |= self.wire.found
        asks = self.draft and not self.yes and self.draft.judge(params, form, asks=True) != "other"
        if not (asks and self.take(params, session, form)):
            (self.aside if self.hand else self.held).append(site)
            self.stop(params, session)
        return False

    def stop(self, params, session):
        self.stopped = True
        self.mark(session, params["frameId"])

    def shows(self):
        """Whether the card showed a message, or a request, and the yes is for that."""
        return isinstance(self.wire, Hand) or isinstance(self.wire, Draft) and not self.wire.bare

    def stop_line(self, site, later, session):
        """The page was about to say something to this site on a line it keeps open."""
        self.mark(session)
        if not self.during:
            self.late.append(site)
            return
        if self.lines.talks:
            # Another tab, that nobody was asked about. The one that was goes on.
            self.aside.append(site)
            return
        # A yes to a message or to a login is for that request, and nobody can read here whether this is it.
        asks = not later and not self.shows() and not isinstance(self.wire, Login)
        if isinstance(self.wire, Draft):
            self.wire.after |= self.wire.found
        self.stopped = True
        self.lines.held += bool(asks)
        (self.held if asks else self.aside).append(site)

    def take(self, params, session, form):
        """Keep the very first one for a yes, when all of it can be shown and this very page sent it."""
        whole = self.draft and self.draft.whole and not params.get("redirectedRequestId")
        mine = session in self.serving or params["frameId"] == self.frame or form and params["frameId"] in self.at
        if self.hand or not whole or not mine or self.sent:
            return False
        hand = Hand(params, session, origin(params["request"]["url"]), form, self.draft)
        # On hold is not refused: this page tries nothing else because of it, and stays if a person says yes.
        self.stopped |= hand.whole
        self.hand, self.void = hand if hand.whole else None, None
        return hand.whole

    def hush(self, sessions):
        """No script of these begins any more, and none is left in the middle of a call: see `Lines.gone`."""
        for session in sessions:
            self.client.call("Emulation.setScriptExecutionDisabled", {"value": True}, session_id=session, timeout_s=2)
        self.lines.rest()

    def cancel(self, session):
        """The rest of the page's script waits behind its question, and would run once nobody holds it any more.
        Cancel is the only answer that asks for nothing."""
        self.client.post("Page.handleJavaScriptDialog", {"accept": False}, session)

    # -------------------------------------------------------------------------------- how the job ends
    def finish(self):
        """Close every page where something was stopped, with all that works for it, so that nothing of it tries
        again once nobody looks. Then the browser is free. What was closed, and what else that took along."""
        self.closing, self.over, told = True, True, dict(closed=set(), dropped=set())
        if not self.fresh_connections:
            return dict(sure=True)
        self.lost = self.sent = False
        self.drop("refused")
        sure = True
        for _ in range(MOST_TABS):
            self.client.call("Browser.getVersion")
            # A page that stands still at a call right now is one to close as well.
            end = time.monotonic() + ASKED_S
            while not self.lines.settled() and time.monotonic() < end:
                self.client.call("Browser.getVersion")
                time.sleep(0.02)
            sure &= self.lines.settled()
            self.decide(all_of_them=True)
            stuck = {target: sites & {self.sites_of.get(target)} for target, sites in self.stuck.items() if target in self.at}
            stuck = {target: sites for target, sites in stuck.items() if sites}
            sites = self.stuck_sites | set().union(*self.stuck.values())
            self.stuck, self.stuck_sites = {}, set()
            if not sites:
                break
            sure &= self.shut(stuck, sites, told)
        else:
            sure = False
        self.end_workers()
        self.untell()
        self.tell("stop()")
        self.lines.close()
        self.fresh_connections.__exit__()
        self.client.call("Browser.getVersion")
        told = {name: sorted(site for site in sites if site != "null")[:5] for name, sites in told.items()}
        return dict({name: sites for name, sites in told.items() if sites}, sure=sure and not self.lost)

    def shut(self, stuck, sites, told):
        """These pages, and the scripts that live without one on these sites. Whether all of it is surely gone."""
        try:
            for session in self.dialogs & self.of(*stuck):
                self.cancel(session)
            waits = {site for target in stuck for site in stuck[target] if self.wants_later(target)}
            # First of all, so that no script of it can open one more tab while the others close.
            self.hush(self.of(*stuck) & self.talking)
            for one in self.client.call("Target.getTargets", {"filter": [{"type": "shared_worker"}]})["targetInfos"]:
                if origin(one["url"]) in sites:
                    self.client.call("Target.closeTarget", {"targetId": one["targetId"]})
            forgotten = self.unregister(sites)
            # What the page asked for last may not be on hold yet. Closed now, nobody would know that it stayed.
            end = time.monotonic() + ASKED_S
            while not self.paused.issuperset(self.seen) and time.monotonic() < end:
                self.client.call("Browser.getVersion")
                time.sleep(0.02)
            self.tell("begin()")
            for target in stuck.keys() & self.at.keys():
                try:
                    self.client.call("Page.navigate", {"url": BLANK}, session_id=self.at[target], timeout_s=5)
                except RuntimeError as error:
                    if CLOSED not in str(error):
                        raise
            # What each part of it sends as it goes away is held, and waited for: that runs with the scripts
            # turned off just the same.
            self.settle()
            self.client.call("Network.clearBrowserCache", session_id=self.fresh_connections.session)
            left = {one["targetId"] for one in self.client.call("Target.getTargets")["targetInfos"] if one["url"] != BLANK}
            told["dropped"] |= waits & forgotten
            told["closed"] |= {site for target in stuck.keys() - left for site in stuck[target]}
            # What was refused while these closed was theirs.
            for target in stuck.keys() - left:
                self.stuck.pop(target, None)
            return not stuck.keys() & left and forgotten >= sites
        except (RuntimeError, TimeoutError):
            return False

    def wants_later(self, target):
        """Whether this site had asked for something to be sent later. Since the first gesture none can, so it is older."""
        session = self.at.get(target)
        with contextlib.suppress(RuntimeError, TimeoutError, KeyError):
            frame = page_secrets.main_frame(self.client, session)["id"]
            world = self.client.call("Page.createIsolatedWorld", dict(frameId=frame, worldName=self.token), session_id=session)
            found = self.client.call("Runtime.evaluate", dict(
                expression="""(async () => {
                  for (const one of await navigator.serviceWorker.getRegistrations())
                    if ((await one.sync?.getTags())?.length) return true;
                  return false })()""",
                contextId=world["executionContextId"], awaitPromise=True, returnByValue=True), session_id=session, timeout_s=TAGS_S)
            return found["result"].get("value") is True
        return False

    def unregister(self, sites):
        """The browser itself wakes a service worker, with no page open, to send what did not leave. The sites that
        surely have none any more."""
        session = self.fresh_connections.session
        self.serves = None
        self.client.call("ServiceWorker.enable", session_id=session)

        def wait(ready):
            end = time.monotonic() + LEAVES_S
            while not ready() and time.monotonic() < end:
                self.client.call("Browser.getVersion")
                time.sleep(0.02)
            return ready()

        def left():
            return {origin(scope) for scope, there in self.serves.items() if there} & sites

        if not wait(lambda: self.serves is not None):
            return set()
        for scope, there in list(self.serves.items()):
            if there and origin(scope) in sites:
                self.client.call("ServiceWorker.unregister", {"scopeURL": scope}, session_id=session)
        wait(lambda: not left())
        self.client.call("ServiceWorker.disable", session_id=session)
        return sites - left()

    def outcome(self, done, sure=True):
        """How a step ended, whatever the step was. This is the only place that says it, and has one rule: when nobody
        can tell how one part of it went, nobody can tell how it went. `sure`: what only that step can know."""
        loose = done == "part" or not sure
        # The last time that anybody listens to the browser. What is read after it is all from the same moment.
        loose |= self.lines.slipped()
        loose |= self.unclear()
        found, after = bool(self.message() and self.message().found), self.twice()
        if self.hand and self.hand.over:
            # The page gave it up at once.
            self.aside.append(self.hand.site)
            self.drop("moved")
        done = "held" if self.held or self.hand else done
        # What stayed and what left cannot both be the whole story.
        doubt = loose or after or done == "held" and (self.sent or bool(self.lines.spoke) or found)
        if doubt:
            # Nobody knows what came of it, so there is nothing to ask, and the page may not go on when nobody looks.
            self.drop("refused")
            self.mark(self.main)
        aside, told = self.aside, {}
        if self.hand:
            # One is asked about. The others of the same gesture go without.
            aside = aside + self.held
        if found and after and not loose and self.answers.get(self.wire.request) in range(200, 400):
            # The message surely left, and only what the page wanted to send after it stayed.
            aside, told = aside + self.held, dict(sent=True, halfway=True)
        elif found:
            told = {"refused" if self.refused() and not doubt else "sent": True}
        if aside:
            told["aside"] = sorted(set(aside))[:5]
        if self.stopped and done == "done":
            told["kept"] = True
        return dict(told, ok=True, done="part" if doubt else done)

    def message(self):
        return self.wire if isinstance(self.wire, (Draft, Hand)) else None

    def twice(self):
        """Who sends something more once the message left may be sending the message in two parts."""
        return bool(self.message() and self.message().after)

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
        self.mark(self.main)
        if not self.during:
            self.late.append(self.site)
            return
        self.held.append(self.site)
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
            self.calls = {number: session for number, session in self.tell(f"say('{self.word}')").items() if not self.silent(session)}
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
            if (self.word, page) in self.here or self.silent(session):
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
            self.hush(self.of(*self.opened) & self.talking)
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
