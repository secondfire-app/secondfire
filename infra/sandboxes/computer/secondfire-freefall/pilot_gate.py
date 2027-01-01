"""Nothing that can change something leaves the browser without a person's yes, from the first page of a job to
its end.

Reading a page never tells everything its scripts will do. So Chromium itself asks about each request. One rule
for every tab, old or new, however its page got there: a form, or a request that can change something, leaves only
for the site that a person read on the card of this very action. Requests that only read go on. Between two gestures
nothing has a yes. What Chromium shows but cannot hold, such as a request of a shared worker, is told apart as sent.
"""
import base64
import collections
import contextlib
import json
import re
import secrets
import time

import pilot_end
import pilot_kept
from pilot_client import Changed, Dialog, Repeats, Unwatched, approved, family, origin
from pilot_draft import Draft, body, header
from pilot_end import WATCHED_S, Ends
from pilot_hand import Hand
from pilot_lines import Lines
from pilot_opened import Opened
from pilot_own import Own
from pilot_passage import NEXT, SEND
from pilot_send import Hidden, Login, Way

READS = ("GET", "HEAD", "OPTIONS")
# What a site asks the browser to do later, also with no page of it open. Nobody could hold that.
LATER = ("background-sync", "periodic-background-sync", "background-fetch")
# How long after the gesture a page may still be on its way. The supervisor gives the whole step 25 seconds.
ARRIVE_S = 10
# How long a request may wait for the page to say what it is part of.
TELL_S = 0.15
WATCH = {"autoAttach": True, "waitForDebuggerOnStart": True, "flatten": True}
PAGES, SHARED = ("page", "iframe"), ("service_worker", "shared_worker")
# What a page says without waiting for an answer.
PASSING = ("Ping", "CSPViolationReport")
# How long the last look before a send may take.
CUT_S = 3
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


class Gate(Ends):
    """All that the browser sends, from the first page of a job to its end, and one gesture at a time in it.

    `gesture` says what the next one may let out. `yes` is a person's own yes to it, `submits` one to sending a form.
    `leads` is the other site that the card of this action showed, if any. `link` is the whole address
    of the link under the gesture. `wire` is what that card said would leave: a draft, a saved login, or the request
    in hand. `draft` reads what a press without a yes tries to send, for the card that will ask about it.
    `follows`: it is a click on that link that needed no yes. `talks`: that card said that the page speaks on a connection it keeps open. `own` knows what is of this job.
    `clear` raises when nothing may leave any more: a Stop, a person at the screen, the time that is over.
    """

    def __init__(self, client):
        self.client = client
        # `holding`: since the first page of the job, for good. `during`: from the moment of a gesture until it ended.
        self.holding = self.during = self.closing = self.unwatched = False
        # `active`: a step is at work, and a question of a page is in its way. `over`: the job is, so nobody answers one.
        self.active = self.opened_once = self.over = False
        # What the sites gave the browser alone since the job began, also what they replaced since: see pilot_kept.hidden.
        self.secrets = set()
        # What happened between the gesture before and this one.
        self.earlier = {}
        # `quiet_tab`: one of its own, for what is asked of the browser and of no page.
        self.passage = self.quiet_tab = None
        self.releasing = False
        # The session that watches each page there is, the page each session is a part of, and its site. A second
        # session on a page is of whoever reads it: that one watches nothing.
        self.at, self.root, self.sites_of, self.readers = {}, {}, {}, set()
        self.sessions, self.asked = set(), {}
        # Pages on their way, by the frame they go to. What the page before them sends as it goes away,
        # it sends when they arrive, however long that takes.
        self.coming, self.arrived, self.until = {}, 0, 0
        # Frames of this page whose last send is not classified yet. Another tab is not this page,
        # and a process that ends is not that classification.
        self.unclassified = {}
        # Which part of a page each request is from.
        self.parts = {}
        # How each address of a frame inside a page was asked for.
        self.forms, self.plain = set(), set()
        self.waiting, self.passed = [], set()
        # The request with a yes that is on its way, until its last answer is all there. Without that nothing else ever leaves.
        self.out = set()
        # What a tab let go: the whole browser asks about it once more. And the last ones that broke off, which it may
        # still ask about too: a page can make those without end.
        self.cleared, self.broken = set(), collections.deque(maxlen=500)
        # The pages and frames there are, those that said they are gone, and those that answered the last call.
        self.token = "p" + secrets.token_hex(12)
        self.pages, self.gone, self.here, self.calls, self.told = {}, set(), set(), {}, []
        # What was empty when its tab was closed.
        self.emptied = set()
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
        # Why, in the words of `pilot_end.DOUBTS`: of the whole job, and of its end.
        self.escapes, self.doubts = {}, {}
        # The one request that waits for a yes, and why the last one can not have it any more.
        self.hand, self.void = None, None
        self.lines = Lines(self)
        self.nothing_yet()

    def nothing_yet(self, page=None, yes=False, submits=False, leads=None, link=None, wire=None, clear=None, draft=None, own=None, follows=False, first=False):
        """How a gesture begins."""
        self.site, self.sites, self.loader = (origin(page.url), page.sites, page.loader) if page else ("null", [], None)
        self.target, self.frame = (page.target, page.frame) if page else (None, None)
        self.main = self.at.get(self.target)
        self.yes, self.submits, self.wire, self.clear = yes, submits, wire, clear or (lambda: None)
        # What a yes lets go waits here for its own turn. Then the site must answer to it.
        self.leaving, self.answers = [], {}
        # Those whose last answer is not all there yet, and those where it never will be.
        self.arriving, self.torn = set(), set()
        # All that had this yes already, and whether the page tried any of it once more.
        self.once, self.again = set(), False
        # Whether any site answered since, also only to send the browser on.
        self.heard = False
        self.covered = [self.site, *([leads] if leads else [])]
        self.settled = self.left = False
        self.began = 0
        # Only the pressed link says where a tab may go: a script that sends one to an address with a question
        # mark can put anything there, or make the site do something.
        self.link = link
        # `told`: how the gesture ended was said already.
        self.next, self.told_end = Opened(link if follows else None, first), False
        # The other tabs that were there before the gesture, with all that is in them. No yes is for them.
        self.elders = self.at.keys() - {self.target}
        self.opened = {}
        # The parts of the page that came after the gesture.
        self.fresh = set()
        # Where what was held was going. `aside` is what the gesture can do without.
        self.held, self.aside, self.sent, self.lost = [], [], False, False
        # Whether a request of its own was stopped, and what reads the one that a person may be asked about.
        self.own_words = own or Own()
        # `after`: something of the site or of the job was stopped once the message had left.
        self.after = False
        # `wanted`: a page that nobody pressed anything on waited for an answer to it.
        self.wanted = False
        self.stopped, self.draft = False, draft or (wire if isinstance(wire, Draft) else None)
        self.frames = 0
        # The next page is there, and the one before it says its last words.
        self.going = False
        # Where the site sent the browser after it took the message, with the last answer there. `astray`: not to
        # a page that says it went well.
        self.went, self.onward, self.final, self.astray = None, None, None, None
        self.coming, self.until = {}, 0
        self.unclassified = {}

    # -------------------------------------------------------------------------------- as long as the job
    def open(self):
        """Watch every tab there is, and every one to come."""
        if self.opened_once:
            return
        self.opened_once = True
        self.passage, self.quiet_tab = Way(self.client), Hidden(self.client).__enter__()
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
        self.client.call("Network.clearBrowserCache", session_id=self.quiet_tab.session)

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
        now = self.between()
        sure = all(one.get("lateOpened") for one in (self.earlier, now) if "late" in one)
        self.earlier = {**self.earlier, **now}
        if not sure:
            self.earlier.pop("lateOpened", None)
        self.nothing_yet(page, **how)
        if self.out:
            raise Repeats()
        if self.hand is not self.wire:
            self.drop("refused")
        if self.main not in self.sessions:
            raise Unwatched()
        self.lines.begin(talks)
        self.all_watched()
        self.ask_again()

    def ask_again(self):
        """Whoever is there says so again: a page that went without a word is nobody to wait for."""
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
        unasked = self.unasked()
        if self.holding:
            self.escapes.update(dict.fromkeys(["unasked"] * bool(unasked) + ["line"] * self.lines.leaked()))
            self.leaked |= self.lines.leaked() or bool(unasked)
        self.seen = {number: site for number, site in self.seen.items() if number not in self.paused | unasked}

    def between(self):
        """What was stopped, or left, since the gesture before. It is told once."""
        self.leaks()
        late, leaked, self.late, self.leaked = sorted(set(self.late))[:5], self.leaked, [], False
        return {**({"late": late} if late else {}), **({"lateOpened": True} if late and self.only_opened() else {}),
                **({"leaked": True} if leaked else {})}

    def only_opened(self):
        """Whether the gesture opened the page of its link, and all that was stopped since is of that page."""
        return self.next.surely({*([self.target] if self.left else []), *self.opened})

    def of_next(self, params, session):
        """Whether the page of the link surely sent this. As the job ends only that page can still be going away."""
        return self.parts.get(params.get("networkId")) in self.fresh or self.over and params["frameId"] in self.next.landed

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
        self.began = time.monotonic()
        self.until = self.began + ARRIVE_S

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
        if method == "Network.responseReceivedExtraInfo":
            self.secrets |= pilot_kept.given(params["headers"])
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
        tab = self.root.get(session)
        self.next.hear(method, params, tab if self.at.get(tab) == session else None)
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
                    if info.get("canAccessOpener"):
                        self.next.tied.add(target)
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
            # The process can end before the document arrives. That is not the classification of what the
            # frame it replaces still sends: that wait started when this page's frame was let through.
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
                if self.during:
                    self.lose("later")
            if word == "gone":
                self.gone.add(page)
            self.here.add((word, page))
        elif method == "Page.frameDetached":
            # Swapped for the next document: it is still on its way, and the one it replaces can still send.
            # Removed from the page: a send that never comes is not a doubt.
            if params.get("reason") == "remove":
                frame = params["frameId"]
                self.coming.pop(frame, None)
                self.unclassified.pop(frame, None)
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
            if self.left and session == self.main or tab in self.next.landed and session == self.at.get(tab):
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
                self.heard = True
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
            self.heard = True
            self.answer(params["requestId"], params["response"]["status"])
            self.going |= any(number == params["requestId"] for number, _ in self.coming.values())
        elif method == "Network.responseReceivedExtraInfo" and params["statusCode"] // 100 != 3:
            # The site did answer, also where the page may not read what: Chromium then tells it failed.
            if self.answers.get(params["requestId"]) == "failed":
                self.answers[params["requestId"]] = None
            self.answer(params["requestId"], params["statusCode"])
            if params["statusCode"] in (204, 205):
                # There is no more to come, and the browser says that this one failed, at times before this.
                self.torn.discard(params["requestId"])
                self.whole(params["requestId"])
        elif method == "Network.webSocketFrameSent":
            # Chromium shows it once it left. A site could send a message, or anything, this way.
            self.frames += self.during
        elif method == "Network.loadingFinished":
            self.whole(params["requestId"])
        elif method == "Network.loadingFailed":
            self.answer(params["requestId"], None)
            self.broken.append(params["requestId"])
            if params["requestId"] in self.arriving:
                # Broken off, given up by the page or kept from it: nobody saw the end of it.
                self.arriving.remove(params["requestId"])
                self.torn.add(params["requestId"])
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
            if session is None and same in self.cleared and "redirectedRequestId" not in params and not self.broke(same[0]):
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

    def on_the_way(self, frame, number, session):
        """This frame is waiting for a document. The one it replaces may still send."""
        self.coming[frame] = number, session
        self.note_left(frame, session)

    def note_left(self, frame, session):
        """A frame of this page navigated. Its last send is not classified, so the step is not done yet.
        Another tab, and a window that just opened, are not this page: their own sends are asked about apart."""
        if not self.during or frame in (None, self.frame) or session is None:
            return
        if self.root.get(session) != self.target:
            return
        if not self.held:
            self.unclassified.setdefault(frame, time.monotonic())

    def decide(self, all_of_them=False):
        waiting, self.waiting = self.waiting, []
        for since, params, session in waiting:
            if params.get("responseStatusCode") is not None or params.get("responseErrorReason"):
                self.answered(params, session)
                continue
            if (self.during and self.out and not (self.torn or all_of_them or params.get("networkId") in self.out)
                    and params["request"]["method"] != "OPTIONS"):
                # All else waits for the answer: what the browser says to that site meanwhile could break its connection.
                self.waiting.append((since, params, session))
                continue
            asked = dict(requestId=params["requestId"])
            if self.broke(params.get("networkId")):
                self.refuse(asked, session)
                continue
            late = all_of_them or time.monotonic() - since >= TELL_S
            form = self.form(params, late)
            if form is None or not (late or self.known(params, session)):
                self.waiting.append((since, params, session))
                continue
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
                    self.on_the_way(params["frameId"], params["networkId"], session)
                if self.during and self.yes and (form or params["request"]["method"] not in READS):
                    self.leaving.append((params, session))
                else:
                    if session is None and params.get("networkId") in self.out:
                        # A tab may ask about a step too. The whole browser asks once about each, and none leaves before.
                        self.tell_way(NEXT)
                    self.client.post("Fetch.continueRequest", asked, session)
            else:
                self.refuse(asked, session)
                if params.get("networkId") in self.out:
                    # The site answered, and where it leads to is not asked.
                    self.stays(params["networkId"])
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
        end = time.monotonic() + pilot_end.LEAVES_S
        while self.ending() and time.monotonic() < end:
            time.sleep(0.02)
        for worker in self.ending():
            for asked, session in self.ended[worker]:
                self.client.post("Fetch.failRequest", dict(asked, errorReason="Aborted"), session)

    def release(self):
        """Let go what a person said yes to: one, and the next when the whole answer is there."""
        if self.releasing or self.closing:
            return
        self.releasing = True
        try:
            while ready := [one for one in self.leaving if self.torn or not self.out or one[0].get("networkId") in self.out]:
                (params, session), more = ready[0], {}
                if self.torn:
                    self.refuse(dict(requestId=params["requestId"]), session)
                    self.leaving.remove(ready[0])
                    continue
                if isinstance(self.wire, Login) and self.wire.sent and self.wire.request == params["requestId"]:
                    more = dict(postData=self.wire.filled(params), interceptResponse=True)
                end = self.clear_way(params.get("networkId"))
                try:
                    self.client.post("Fetch.continueRequest", dict(requestId=params["requestId"], **more), session, by=end)
                except Repeats:
                    self.stays(params.get("networkId"))
                    raise
                self.leaving.remove(ready[0])
                self.sent = True
                self.answers[params.get("networkId")] = None
                self.arriving.add(params.get("networkId"))
                if self.leads_on(params.get("networkId")):
                    self.went = origin(params["request"]["url"]), params["resourceType"] == "Document"
                self.until = max(self.until, time.monotonic() + ARRIVE_S)
                self.limit = max(self.limit, self.until + pilot_end.LEAVES_S)
        finally:
            self.releasing = False

    def clear_way(self, number):
        """This one leaves next. If a connection to its site breaks before the answer, nothing more goes there. The last
        look has one end, for each word to the browser and from it. The word that sends has to be on its way by then too."""
        self.passage.say(SEND)
        self.out, end = {number}, time.monotonic() + CUT_S
        self.client.end = end
        try:
            self.clear()
            return end
        except BaseException as error:
            self.stays(number)
            if isinstance(error, TimeoutError):
                raise Repeats() from error
            raise
        finally:
            self.client.end = None

    @staticmethod
    def what(params):
        """What makes a request the same as another one. Chromium makes up a new boundary each time."""
        data, edge = body(params), header(params, "content-type").partition("boundary=")[2].encode()
        return params["request"]["method"], params["request"]["url"], data and data.replace(edge, b"") if edge else data

    def let_go(self, hand):
        """The request in hand, as the page made it, once. False when it is not there any more: then it did not leave."""
        params, number, same, filled = hand.params, hand.request, self.what(hand.params), hand.filled()
        end, self.hand = self.clear_way(number), None
        self.once.add(same)
        if hand.session is not None and number:
            self.cleared.add((number, params["request"]["method"], hand.url))
        self.passed.add(params["requestId"])
        hand.found = self.sent = True
        self.answers[number] = None
        self.arriving.add(number)
        self.went = origin(hand.url), params["resourceType"] == "Document"
        if self.went[1] and hand.session is not None:
            self.on_the_way(params["frameId"], number, hand.session)
        self.until = max(self.until, time.monotonic() + ARRIVE_S)
        self.limit = max(self.limit, self.until + pilot_end.LEAVES_S)
        try:
            self.client.call("Fetch.continueRequest", dict(requestId=params["requestId"], **filled), session_id=hand.session, by=end)
        except (RuntimeError, Repeats) as error:
            # Only these say that it did not leave: it was not on hold any more, or no word of it was written in time.
            if isinstance(error, RuntimeError) and "Invalid InterceptionId" not in str(error):
                raise
            self.whole(number)
            hand.found = self.sent = False
            self.answers.pop(number)
            self.coming.pop(params["frameId"], None)
            if isinstance(error, Repeats):
                self.hand = hand
                raise
            self.void = "moved"
            return False
        return True

    def drop(self, why):
        """Nobody can say yes to it any more."""
        hand, self.hand = self.hand, None
        if hand:
            self.void = hand.over = hand.over or why
            self.mark(hand.session, hand.params["frameId"])
            self.refuse(dict(requestId=hand.params["requestId"]), hand.session)

    def strayed(self):
        """The site took the message and sent the browser on. Only a good answer of that very site says that it went
        well, and not one that asks for a password: there the message may be lost, with who was signed in."""
        (url, session, number), (site, page) = self.onward, self.went
        if self.final not in range(200, 300) or not approved(origin(url), [site]):
            return True
        end = time.monotonic() + pilot_end.LEAVES_S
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
        login.answered, login.refused = True, 400 <= status < 500
        if good:
            self.client.post("Fetch.continueRequest", asked, session)
        else:
            login.leaked = True
            self.client.post("Fetch.failRequest", dict(asked, errorReason="Aborted"), session)

    def known(self, params, session):
        """Whether the page said which part of it sends this. Only one that went away leaves a doubt."""
        reads = params["request"]["method"] in READS
        new = self.left and session == self.main or self.root.get(session) in self.next.landed
        return reads or not new or params.get("networkId") in self.parts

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
            self.wanted |= kind not in PASSING
            if known or whole or self.own_words.within(params):
                self.late.append(site)
                self.next.others |= not self.of_next(params, session)
                self.mark(session, params["frameId"])
            return False
        if self.yes and self.what(params) in self.once:
            # A yes is for one time. Whoever sends the same again does not know that the first one arrived.
            self.again = True
            self.stop(params, session)
            return False
        # Of what a page that is gone sends, only the browser still tells, and not under any number. A yes was
        # never meant for it.
        gone = self.yes and session is None and not params.get("networkId")
        # The page that says it is not there any more, and cannot say it again.
        last = self.yes and (self.going or gone) and not form
        passing = kind in PASSING or last
        # A page that came after the gesture. A yes to a message or to a login says nothing of what it wants.
        later = not whole and self.parts.get(params.get("networkId")) in self.fresh
        if self.yes and approved(site, self.covered) and (self.submits or not form) and not passing and not (later and self.wire):
            elder = self.elder(session, params["frameId"])
            if isinstance(self.wire, (Draft, Hand)):
                wire = "other" if elder else self.wire.judge(params, form)
            # The yes to a login is for the one request that signs in, and for nothing the site does after it.
            if self.wire is None and not elder or wire == "send":
                self.once.add(self.what(params))
                return True
            if wire == "differs" and self.take(params, session, form):
                return False
            (self.held if wire == "differs" else self.aside).append(site)
            self.unclassified.pop(params["frameId"], None)
            self.stop(params, session)
            return False
        # Telling another company about a visit is no reason to ask a person. Nor can they be asked for a page that
        # came after the gesture, or for a word it says in passing: it goes without.
        if (not known or last or later or passing) and not whole:
            if known or self.own_words.within(params):
                self.stop(params, session, passing=passing and not later)
            self.aside.append(site)
            self.unclassified.pop(params["frameId"], None)
            return False
        asks = self.draft and not self.yes and self.draft.judge(params, form, asks=True) != "other"
        if not (asks and self.take(params, session, form)):
            (self.aside if self.hand else self.held).append(site)
            self.unclassified.pop(params["frameId"], None)
            self.stop(params, session)
        return False

    def stop(self, params, session, passing=False):
        self.stops(origin(params["request"]["url"]), self.of_next(params, session), passing)
        self.mark(session, params["frameId"])

    def stops(self, site, new, passing=False):
        """`new`: surely of the page that the gesture opened. `passing`: a word that hears no answer, or the last one
        of a page. Anything else may be the rest of a message that left, such as one that its site wants passed on."""
        self.stopped = True
        self.after |= not passing and bool(self.message() and self.message().found)
        self.next.others |= not new
        if self.told_end:
            self.late.append(site)

    def shows(self):
        """Whether the card showed a message, or a request, and the yes is for that."""
        return isinstance(self.wire, Hand) or isinstance(self.wire, Draft) and not self.wire.bare

    def stop_line(self, site, later, session):
        """The page was about to say something to this site on a line it keeps open."""
        self.mark(session)
        root = self.root.get(session)
        new = root in self.next.landed and (later or root != self.target)
        if not self.during:
            self.wanted = True
            self.late.append(site)
            self.next.others |= not new
            return
        if self.lines.talks:
            # Another tab, that nobody was asked about. The one that was goes on.
            self.aside.append(site)
            return
        # A yes to a message or to a login is for that request, and nobody can read here whether this is it.
        asks = not later and not self.shows() and not isinstance(self.wire, Login)
        self.stops(site, new)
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
        if hand.whole:
            self.stops(hand.site, False)
        self.hand, self.void = hand if hand.whole else None, None
        return hand.whole
