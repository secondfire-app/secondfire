"""How a step ends, and how the job does: a step only once the page is quiet, and the job only once every page where
something was stopped is gone.
"""
import contextlib
import secrets
import time

import page_secrets
import pilot_guard
from pilot_client import EMPTY, Repeats, approved, close_tabs, family, origin, tabs
from pilot_draft import Draft
from pilot_hand import Hand
from pilot_passage import FREE, KNOWN
from pilot_send import Login

READS = ("GET", "HEAD", "OPTIONS")
# How long the browser may take to say what a site still wants to send later.
TAGS_S = 2
# How long what a page asked for may take to be on hold.
ASKED_S = 1
# How long the page must send nothing new, and how long to wait for that at most.
QUIET_S, MOST_S = 0.3, 1.5
# How long a page that is going away may take to say that it is done with that.
LEAVES_S = 3
# Chromium may refuse for some seconds after a page came to forget the worker of its site, and does not say so. How long
# it is asked again once the page is closed.
FORGETS_S = 6
# How long the loading of a page may take to end once it was told to stop, and one tab to be watched or emptied.
STOP_S, WATCHED_S = 2, 4
# How long the page behind a new tab has for what the press made it send. Chromium slows down what is behind.
BEHIND_S = 2
# How many times pages are closed, when closing them brings more.
MOST_TABS = 3
# Chromium's answer for a tab that is closed already.
CLOSED = "'code': -32001"


# Why nobody knows how a job ended, for whoever looks after the server. All the words there are: nothing of a page is
# ever among them. The first two say why something may have left.
DOUBTS = (
    "unasked",  # a page sent something, and the browser never asked about it
    "line",  # a page said something on a connection that it keeps open
    "call",  # a page still stands still at a call
    "more",  # closing pages brought more of them, each time
    "coming",  # a page was still on its way
    "later",  # this browser sends for a page that is gone
    "ending",  # a service worker that was to end is still there
    "working",  # a worker may still be busy with the last thing it got
    "answer",  # a page or a worker that is there says nothing
    "leaving",  # a page never said that it is gone
    "closing",  # the browser refused something while pages were being closed
    "silent",  # the browser did not answer in time
    "full",  # a page was not empty when its tab closed
    "tab",  # a tab did not close
    "worker",  # a site kept its service worker
    "crowded",  # something was still there when all was closed
    "holder",  # the process that held the browser is gone
)


class Ends:
    """The part of a gate that ends things."""

    # The tab that stays when the job is over.
    own = None

    def doubt(self, *why):
        """Nobody will know how this ended. Always False."""
        self.doubts.update(dict.fromkeys(why))
        return False

    def lose(self, *why):
        self.doubt(*why)
        self.sent = self.lost = True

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
        again once nobody looks. Then everything else. Only a browser where no site is at work any more is let go.
        What was closed because of what it tried, and what else that took along."""
        self.closing, self.over, told = True, True, dict(closed=set(), dropped=set())
        if not self.quiet_tab:
            return dict(sure=True)
        self.lost = self.sent = False
        self.doubts = {}
        self.drop("refused")
        if self.holding:
            # A browser ends with its last tab, so this one stays. It is there before the others go, and never one of them:
            # a tab that opens while they close is emptied and closed as well, and Chromium does not always say so in time.
            self.own = self.client.call("Target.createTarget", {"url": "about:blank", "background": True})["targetId"]
        sure = True
        for _ in range(MOST_TABS):
            self.client.call("Browser.getVersion")
            # A page that stands still at a call right now is one to close as well.
            end = time.monotonic() + ASKED_S
            while not self.lines.settled() and time.monotonic() < end:
                self.client.call("Browser.getVersion")
                time.sleep(0.02)
            sure &= self.lines.settled() or self.doubt("call")
            self.decide(all_of_them=True)
            stuck = {target: sites & {self.sites_of.get(target)} for target, sites in self.stuck.items() if target in self.at}
            stuck = {target: sites for target, sites in stuck.items() if sites}
            sites = self.stuck_sites | set().union(*self.stuck.values())
            self.stuck, self.stuck_sites = {}, set()
            if not sites:
                break
            for target, site in self.kin(stuck, sites).items():
                stuck.setdefault(target, set()).add(site)
                sites.add(site)
            sure &= self.shut(stuck, sites, told)
        else:
            sure = self.doubt("more")
        self.end_workers()
        sure &= not self.lost and (not self.holding or self.leave_none())
        if sure:
            # Otherwise something of them may still be there, and all stays on hold until the guard has ended it.
            self.untell()
            self.tell("stop()")
            self.lines.close()
            self.quiet_tab.__exit__()
            # Whoever has the browser next, such as a person, needs no one that holds it.
            with contextlib.suppress(Repeats):
                self.passage.say(FREE)
            self.client.call("Browser.getVersion")
        told = {name: sorted(site for site in sites if site != "null")[:5] for name, sites in told.items()}
        return dict({name: sites for name, sites in told.items() if sites}, sure=sure and not self.lost)

    def leave_none(self):
        """The job is over, and so is its browser: no page, and no script without one, is there when nobody holds it any
        more. What they still try as they go is stopped, and told, like all that comes after the last gesture."""
        for _ in range(MOST_TABS):
            self.client.call("Browser.getVersion")
            rest = {target: {self.sites_of.get(target, "null")} for target in self.at if target != self.own}
            sites = set().union(*rest.values(), self.served(), (origin(one["url"]) for one in pilot_guard.there(self.client).values()))
            if not self.shut(rest, sites, dict(closed=set(), dropped=set())):
                return False
            if self.alone():
                return True
        return self.doubt("crowded")

    def alone(self):
        """Whether nothing but the tab that stays is there. A service worker that the browser forgot lives on for as long as it is
        watched, so it is stopped first."""
        session, end = self.quiet_tab.session, time.monotonic() + ASKED_S
        for word in ("enable", "stopAllWorkers", "disable"):
            self.client.call(f"ServiceWorker.{word}", session_id=session)
        while there := pilot_guard.there(self.client).keys() - {self.own}:
            if time.monotonic() >= end:
                break
            time.sleep(0.02)
        return not there

    def kin(self, stuck, sites):
        """The tabs that could send what one of these could not, by site: those of the same site, those that opened one
        of them or were opened by one, and those without an address. A page can write a whole page into such a tab, and
        what that one sends Chromium tells as sent by the page that opened it, so nobody knows which of them it was."""
        there, found = tabs(self.client), {}
        there.pop(self.own, None)
        empty = {one for one, info in there.items() if info["url"][:6] in ("", "about:")}
        for target in there.keys() & self.at.keys():
            found[target] = self.sites_of.get(target, "null")
            # The page that wrote an empty one may have gone on to another site since.
            if target in empty or found[target] == "null":
                found[target] = "null"
                with contextlib.suppress(RuntimeError, TimeoutError):
                    found[target] = origin(page_secrets.main_frame(self.client, self.at[target]).get("securityOrigin", ""))
        pairs = [(one, info["openerId"]) for one, info in there.items() if "openerId" in info]

        def linked(near, pairs):
            while more := {one for pair in pairs if near & {*pair} for one in pair} - near:
                near = near | more
            return near

        near = linked(stuck.keys() | {one for one, site in found.items() if site in sites}, pairs)
        # An empty one that is still of the page that opened it is told as that one, and nothing of that one was stopped.
        # Of any other nobody knows whose it is, which says nothing against the page that opened it.
        alone = {one for one in (empty & found.keys()) - near
                 if found[one] == "null" or found[one] != found.get(there[one].get("openerId"))}
        near |= linked(alone, [pair for pair in pairs if pair[0] not in alone])
        return {one: found[one] for one in near & found.keys()}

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
            # A page without an address has no service worker, and the browser's own extensions, which have one, are no site.
            serving = sites - {"null"}
            forgotten = self.unregister(serving, ASKED_S)
            # What the page asked for last may not be on hold yet. Closed now, nobody would know that it stayed.
            self.unasked()
            self.tell("begin()")
            for target in stuck.keys() & self.at.keys():
                try:
                    self.client.call("Page.navigate", {"url": EMPTY}, session_id=self.at[target], timeout_s=5)
                except RuntimeError as error:
                    if CLOSED not in str(error):
                        raise
            # What each part of it sends as it goes away is held, and waited for: that runs with the scripts
            # turned off just the same.
            self.settle()
            self.client.call("Network.clearBrowserCache", session_id=self.quiet_tab.session)
            # What a page sends while its tab is closed can not be held, so first each one must be seen to be empty.
            there = tabs(self.client)
            full = {target for target in stuck.keys() & there.keys() if there[target]["url"] != EMPTY}
            # An empty one has nothing to send, and does not always say that it goes.
            self.emptied |= self.of(*(stuck.keys() - full))
            gone = close_tabs(self.client, set(stuck), LEAVES_S)
            if not forgotten >= serving:
                forgotten |= self.unregister(serving - forgotten, FORGETS_S)
            told["dropped"] |= waits & forgotten
            told["closed"] |= {site for target in gone for site in stuck[target]}
            # What was refused while these closed was theirs.
            for target in gone:
                self.stuck.pop(target, None)
            wrong = dict(full=full, tab=gone != stuck.keys(), worker=not forgotten >= serving)
            return not any(wrong.values()) or self.doubt(*(why for why in wrong if wrong[why]))
        except RuntimeError:
            return self.doubt("closing")
        except TimeoutError:
            return self.doubt("silent")

    def unasked(self):
        """What a page sent and the browser did not ask about. It says the first a moment before it does the second, so
        all that was said until now gets that moment. What is said meanwhile is for the next time."""
        said, end = set(self.seen), time.monotonic() + ASKED_S
        # A browser that does not answer any more leaves it as it is.
        with contextlib.suppress(RuntimeError, TimeoutError, OSError):
            while not self.paused.issuperset(said) and time.monotonic() < end:
                self.client.call("Browser.getVersion")
                time.sleep(0.02)
        return said & self.seen.keys() - self.paused

    def wants_later(self, target):
        """Whether this site had asked for something to be sent later. Since the first page of the job none can, so it is older."""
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

    def served(self):
        """The sites that have a service worker, also one that sleeps."""
        self.serves, session = None, self.quiet_tab.session
        for word in ("enable", "disable"):
            self.client.call(f"ServiceWorker.{word}", session_id=session)
            self.client.call("Browser.getVersion")
        return {origin(scope) for scope, there in (self.serves or {}).items() if there}

    def unregister(self, sites, most_s):
        """The browser itself wakes a service worker, with no page open, to send what did not leave. The sites that
        surely have none any more."""
        session, end = self.quiet_tab.session, time.monotonic() + most_s

        def left():
            return sites if self.serves is None else {origin(scope) for scope, there in self.serves.items() if there} & sites

        # Chromium does not always tell that one is gone. So it is asked again which ones there are.
        while True:
            self.serves = None
            self.client.call("ServiceWorker.enable", session_id=session)
            again, asked = time.monotonic() + ASKED_S, set()
            while left() and time.monotonic() < again:
                for scope, there in list((self.serves or {}).items()):
                    if there and scope not in asked and origin(scope) in sites:
                        asked.add(scope)
                        self.client.call("ServiceWorker.unregister", {"scopeURL": scope}, session_id=session)
                self.client.call("Browser.getVersion")
                time.sleep(0.02)
            self.client.call("ServiceWorker.disable", session_id=session)
            if not left() or time.monotonic() >= end:
                return sites - left()

    def outcome(self, done, sure=True):
        """How a step ended, whatever the step was. This is the only place that says it, and has one rule: when nobody
        can tell how one part of it went, nobody can tell how it went. What the site said for certain is told all the
        same. `sure`: what only that step can know."""
        loose = done == "part" or not sure or bool(self.unasked())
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
            told = {"refused" if self.refused() else "sent": True}
        elif isinstance(self.wire, Login) and self.wire.refused:
            told = dict(refused=True)
        if aside:
            told["aside"] = sorted(set(aside))[:5]
        if self.stopped and done == "done":
            told["kept"] = True
            if self.only_opened():
                told["opened"] = True
        self.told_end = True
        return dict(told, ok=True, done="part" if doubt else done)

    def answer(self, number, status):
        """The site answered, or never will: None is a request that came to nothing."""
        if number in self.answers and self.answers[number] is None:
            self.answers[number] = status or "failed"
        if status and status // 100 != 3 and self.leads_on(number):
            self.final = status

    def whole(self, number):
        """All of its last answer is there."""
        if number in self.torn:
            # The browser's own page about the failure arrives under the same number.
            return
        self.arriving.discard(number)
        if number in self.out:
            self.out = set()
            self.tell_way(KNOWN)

    def ends(self, number):
        """This page is not on its way any more. Whether it was."""
        frames = [frame for frame, (coming, _) in self.coming.items() if coming == number]
        for frame in frames:
            del self.coming[frame]
        return bool(frames)

    def knows_site(self, site):
        return approved(site, [*self.sites, *self.covered]) or family(site) == family(self.site)

    def note_aborted_write(self, params, session):
        """A swapped document's write may fail before its interception is reported."""
        if (not self.during or not self.holding or self.yes or self.target is None
                or self.root.get(session) != self.target or "redirectedRequestId" in params
                or params["resourceType"] not in ("Fetch", "XHR")):
            return
        number = params.get("networkId")
        outgoing = self.parts.get(number)
        incoming = self.replacement_loaders.get((self.target, params["frameId"]))
        request = params["request"]
        site = self.seen.get(number)
        if (outgoing and incoming and outgoing != incoming and request["method"] not in READS
                and site and site == origin(request["url"]) and self.knows_site(site)):
            (self.aside if self.hand else self.held).append(site)
            self.stop(params, session)

    def broke(self, number):
        """It never goes on, however late the browser asks: it broke off, also before this, or nobody knows how it ended."""
        return number in self.torn or number in self.broken

    def stays(self, number):
        """It does not leave. When an answer led to it, nobody knows how that would have ended."""
        if number in self.arriving:
            self.arriving.remove(number)
            self.torn.add(number)
        self.whole(number)

    def tell_way(self, word):
        try:
            self.passage.say(word)
        except Repeats:
            # Gone while something was on its way, so nobody knows what came of that.
            self.lose()

    def leads_on(self, number):
        """Whether this is the message that the card showed."""
        return isinstance(self.wire, (Draft, Hand)) and self.wire.found and number == self.wire.request

    def refused(self):
        """Whether the site answered that it does not take the message."""
        return self.answers.get(self.wire.request) in range(400, 500)

    def message(self):
        return self.wire if isinstance(self.wire, (Draft, Hand)) else None

    def twice(self):
        """Who sends something more once the message left may be sending the message in two parts."""
        return bool(self.message() and self.after)

    def unclear(self):
        """Whether nobody knows what came of it: an answer or a page is not all there, or something left on a line that is
        kept open."""
        unanswered = self.arriving or self.torn or any(one is None or one == "failed" or one >= 500 for one in self.answers.values())
        # What a page says on a line it keeps open cannot be held: a message may have left that way.
        draft = self.message()
        aloud = draft and (self.astray or not draft.found and self.frames and not self.lines.talks)
        return bool(self.lost or self.again or unanswered or aloud)

    def refuse_unread(self, request):
        """Too large to read whose it is, so every tab is told to stop it."""
        for session in (None, *self.sessions):
            self.client.post("Fetch.failRequest", dict(requestId=request, errorReason="Aborted"), session)
        self.mark(self.main)
        if not self.during:
            self.late.append(self.site)
            self.next.others = True
            return
        self.held.append(self.site)
        self.stops(self.site, False)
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
            self.lose("coming")
            # A frame of another site stops only along with the page around it.
            for session in {self.main, *(session for _, session in self.coming.values())} & self.sessions:
                with contextlib.suppress(RuntimeError):
                    self.client.call("Page.stopLoading", session_id=session)
            self.quiet(start, time.monotonic() + STOP_S)
        self.decide(all_of_them=True)
        # The page of a link is only said to be there once all of it is.
        end, behind = time.monotonic() + LEAVES_S, self.began + BEHIND_S if self.next.pages and not self.left else 0
        while self.stopped and not self.closing and (self.next.coming or time.monotonic() < behind) and time.monotonic() < end:
            self.client.call("Browser.getVersion")
            time.sleep(0.02)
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
            waits = self.coming or self.leaving or self.arriving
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
            self.lose(*self.missing(now))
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
            self.lose("leaving")
            return True
        return False

    def missing(self, now):
        """What the wait for all to be said was still for."""
        waits = dict(ending=self.ending(), working=now < self.working, answer=self.calls, leaving=self.unheard())
        return [why for why in waits if waits[why]]

    def unheard(self):
        """Pages that may still be busy with going away."""
        left, free = set(), set()
        for page, session in self.pages.items():
            if (self.word, page) in self.here or self.silent(session):
                free.add(session)
            # A frame shares one thread with the page around it, which is older: that one is not busy any more.
            elif page not in self.gone and session not in free | self.emptied:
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
                self.client.call("Page.navigate", {"url": EMPTY}, session_id=session, timeout_s=WATCHED_S)
            except (RuntimeError, TimeoutError) as error:
                self.sent = self.sent or CLOSED not in str(error)
        self.settle()
        for target in closing.keys() - close_tabs(self.client, set(closing), LEAVES_S):
            self.sent = True
            self.mark(closing[target])
        for target in closing:
            self.opened.pop(target, None)
