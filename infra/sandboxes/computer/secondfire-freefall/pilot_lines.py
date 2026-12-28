"""What a page says on a connection it keeps open: WebSocket, WebTransport and WebRTC.

Chromium asks nobody about these, so the page itself is stopped at the very call that would send, or
that would open one more connection: its address can carry something as well. The message is never made,
and the connection stays. Where the call cannot be taken back, the connection is closed before it goes on.
What was not stopped is still seen as it leaves, and then nobody says «done».

A page that opens while somebody watches may not even greet its server: only a yes to a card that told of the
connection lets it talk, and only during that gesture.
"""
import json
import time

from pilot_draft import Draft
from pilot_hand import Hand
from pilot_send import Hidden

SOCKET, CHANNEL, PEER = "WebSocket.prototype.send", "RTCDataChannel.prototype.send", "RTCPeerConnection"
OPENS = ("WebSocket", "WebSocketStream", "WebTransport")
STOPS = (SOCKET, CHANNEL, *OPENS, PEER, f"{PEER}.prototype.setConfiguration")
# How long a call may wait to be judged, all of them to end, and Chromium to count.
JUDGE_S, END_S, COUNT_S = 1, 3, 3
# How long a page stays without its network, for one call to come to nothing.
OFFLINE_S = 0.5
ONLINE = {"latency": 0, "downloadThroughput": -1, "uploadThroughput": -1}
# The pages of one process share these functions: where one of them is stopped already, so is this one.
EXISTS = "already exists"
NATIVE = "function WebTransport() { [native code] }"
CLOSE = "function() { for (const one of this) try { one.close() } catch {} }"
# A frame that comes while the page around it stands still does not stop itself. It does so once more when
# its first element is there, which is before any script of its own.
STANDS = """function %s() {
  let stood = self === top && location.href === 'about:blank';
  if (!stood) debugger;
  if (stood) return;
  const first = new MutationObserver(function %s() { first.disconnect(); debugger; });
  first.observe(document, { childList: true, subtree: true });
}"""
# Whether any of them is open or on its way. One that ended says so at once.
ALIVE = """async function() {
  const over = (one) => Promise.race([one.closed.then(() => true, () => true), new Promise((go) => setTimeout(go, 0))]);
  return !(await Promise.all([...this].map(over))).every(Boolean);
}"""


class Calls(Hidden):
    """Chromium's own list of WebRTC connections, with how many messages each one sent. No page can hide one."""
    url = "chrome://webrtc-internals"
    ready = "typeof chrome?.send === 'function' && typeof peerConnectionDataStore === 'object'"

    def __enter__(self):
        super().__enter__()
        # A connection leaves the list with its page. Its tab was there for a moment all the same.
        self.ask("""window.seen = new Set(); window.marks = [];
            new MutationObserver((all) => all.forEach(({ addedNodes }) => addedNodes.forEach(({ id }) => seen.add(id))))
              .observe(document.body, { childList: true, subtree: true }); 1""")
        return self

    def counts(self, all_of_them=True):
        """Counted now. None where Chromium does not say in time."""
        # Chromium lists a connection a moment after it began, in order: once it lists this one, it listed all before.
        marks = self.ask("marks.push(new RTCPeerConnection())") if all_of_them else 0
        asked, end = self.ask("new Date().toISOString()"), time.monotonic() + COUNT_S
        while True:
            own, seen, found = json.loads(self.ask("""(() => {
              const all = Object.entries(JSON.parse(JSON.stringify(peerConnectionDataStore)));
              const mine = new Set(all.filter(([, { url }]) => url === location.href).map(([id]) => id));
              return JSON.stringify([mine.size, [...seen].filter((id) => /^\\d+-\\d+$/.test(id) && !mine.has(id)),
                all.filter(([id]) => !mine.has(id)).map(([id, one]) => {
                  const stats = Object.entries(one.stats ?? {});
                  return [id, stats.map(([, { endTime }]) => endTime).sort().at(-1) ?? '', stats
                    .filter(([name]) => name.endsWith('-messagesSent')).map(([, { values }]) => JSON.parse(values).at(-1))]})]) })()"""))
            # It counts about once a second. What it counted before says nothing about now, also when it comes only now.
            if own >= marks and all(at > asked for _, at, _ in found):
                return {**dict.fromkeys(seen, 0), **{name: sum(sent) for name, _, sent in found}}
            if time.monotonic() >= end:
                return None
            time.sleep(0.05)


class Lines:
    def __init__(self, gate):
        self.gate, self.client, self.word = gate, gate.client, gate.token + "stop"
        # Each world a page's scripts run in, which one a script belongs to, and the calls stopped there.
        self.worlds, self.scripts, self.stops, self.arming = {}, {}, {}, {}
        # The pages that stand still now, and why. The tabs that wait for us to begin.
        self.standing, self.unborn = {}, {}
        # What was let go: the next connection or message of that session is not a surprise.
        self.let, self.strange, self.spoke = {}, set(), set()
        # Since when a page has no network, so that one call of it comes to nothing.
        self.offline, self.calls, self.before = {}, None, {}
        # `hidden`: worlds where a connection may be open that nothing can be seen of. `slip`: something left.
        self.hidden, self.slip, self.closing = set(), False, False
        # How much of what the gate held was to be said on a line.
        self.held = 0
        # Only a yes to a card that told of it lets the page talk, with its own workers and the tabs it opens. Any
        # other yes is for the press or the request it showed, and the other tabs of the browser had none at all.
        self.talks, self.family = False, set()
        # The worlds where Chromium did not say that it stops at a call.
        self.blind, self.over = set(), set()
        # The worlds that are asked whether something is open there. They answer after a moment, and a page that stands
        # still has none. Before its first script nothing can be open, so then nobody asks: see `begins`.
        self.asking = {}

    # -------------------------------------------------------------------------------- what is watched
    def open(self):
        self.calls = Calls(self.client).__enter__()

    def begin(self, talks):
        """What was said before is not of this gesture."""
        for key in self.over & self.worlds.keys():
            del self.worlds[key]
        self.blind -= self.over
        self.hidden -= self.over
        self.over, self.let, self.spoke, self.held, self.slip = set(), {}, set(), 0, False
        self.strange, self.family = set(), {self.gate.target}
        self.talks = talks
        self.before = {} if talks else self.calls.counts(all_of_them=False) or {}

    def rests(self):
        """Between two gestures no page talks."""
        self.talks, self.spoke = False, set()

    def free(self, session):
        """Whether what this page says now has a person's yes: the page of the card, its frames and workers, the
        shared ones of its site, and the tabs that it opened during the press."""
        gate = self.gate
        return self.talks and (gate.root.get(session) in self.family
                               or session in gate.sites_of and gate.sites_of[session] == gate.site)

    @property
    def keeps(self):
        return bool(self.hidden & self.worlds.keys() - self.over)

    def join(self, child, info, parent):
        """A tab that the page of the card opened during the press. One that was there already is another page."""
        if self.gate.during and info.get("openerId") in self.family:
            self.family.add(info["targetId"])

    def watch(self, session, kind):
        needs = [("Network.enable", {"maxPostDataSize": 0})] if kind == "worker" else []
        # The worlds there are already are only told to whoever begins to listen.
        needs += [("Runtime.disable", {}), ("Debugger.enable", {}), ("Runtime.enable", {})]
        if kind in ("page", "iframe"):
            needs.insert(0, ("Page.enable", {}))
            # Every new page and frame stands still before its first script, until its calls are watched. Not
            # the empty one a tab begins with: it waits for us as it is, and would never move again.
            needs.append(("Page.addScriptToEvaluateOnNewDocument", dict(source=f"({STANDS % (self.word, self.word + 'late')})()")))
        return needs

    def wake(self, session, info):
        """A new worker, or a tab that the page can reach into, runs once the world it already has is watched."""
        if info["type"] in ("page", "iframe") and not info.get("canAccessOpener"):
            return self.post(session, "Runtime.runIfWaitingForDebugger")
        self.unborn[session] = time.monotonic() + JUDGE_S

        def told(_):
            if session in self.unborn:
                self.unborn[session] = 0
                self.turn()

        self.post(session, "Runtime.getIsolateId", told)

    def ready(self):
        return not self.arming and not self.standing and not self.unborn

    def unsure(self):
        """Whether a page that is still there may make a call unseen."""
        return bool(self.blind & self.worlds.keys() - self.over)

    def arm(self, key, late=False):
        """Stop at each of these calls in this world. What a page put in their place is stopped just the same."""
        session, world, functions = key[0], self.worlds[key], {}
        self.arming[key] = len(STOPS)

        def one_less(_=None):
            if key in self.arming:
                self.arming[key] -= 1
                if not self.arming[key]:
                    del self.arming[key]
                    self.turn()

        def found(name, reply):
            function = reply.get("result", {}).get("result", {})
            if "result" not in reply:
                self.blind.add(key)
            if name == "WebTransport" and function.get("description") != NATIVE and self.worlds.get(key, {}).get("secure"):
                # A page that put something else in its place may hide one that is open.
                self.hides(key)
            functions[name] = function["objectId"] if function.get("type") == "function" else None
            if functions[name]:
                world["process"] = functions[name].split(".")[0]
            if not late:
                stop(name)
            elif len(functions) == len(STOPS):
                self.loosen(world.get("process"), key, lambda: [stop(name) for name in functions])

        def stop(name):
            if not functions[name]:
                return one_less()

            def stopped(reply):
                if "breakpointId" in reply.get("result", {}):
                    self.stops[session, reply["result"]["breakpointId"]] = name, key
                elif late or EXISTS not in reply.get("error", {}).get("message", ""):
                    self.blind.add(key)
                if name == "WebTransport" and not self.gate.holding and not self.begins(key):
                    self.asking[key] = one_less
                    return self.every(key, name, ALIVE, told)
                one_less()

            self.post(session, "Debugger.setBreakpointOnFunctionCall", stopped, objectId=functions[name])

        def told(reply):
            if not self.asking.pop(key, None):
                return
            if reply.get("result", {}).get("result", {}).get("value") is not False:
                self.hides(key)
            one_less()

        for name in STOPS:
            self.post(session, "Runtime.evaluate", lambda reply, name=name: found(name, reply),
                      expression=f"self.{name.replace('.prototype.', '?.prototype?.')}", silent=True,
                      uniqueContextId=world["uniqueId"])

    def begins(self, key):
        """Whether this world stands still before its first script."""
        one = self.standing.get(key[0], {})
        return one.get("why") == "new" and one["world"] == key

    def hides(self, key):
        """A page that began while it was watched has no connection that nobody saw."""
        if not self.gate.holding:
            self.hidden.add(key)

    def loosen(self, process, new, then):
        """What came while its process stood still does not stop at calls that are watched there already, whichever
        page watches them. So for a moment nobody does: all of that process stands still until they do again."""
        others = [key for key, world in self.worlds.items() if key != new and world.get("process") == process]
        homes = {new[0], *(session for session, _ in others)}
        stops = [stop for stop in self.stops if stop[0] in homes]
        left = [len(stops) + 1]

        def removed(_=None):
            left[0] -= 1
            if not left[0]:
                then()
                for key in others:
                    if key in self.worlds:
                        self.arm(key)

        for stop in stops:
            del self.stops[stop]
            self.post(stop[0], "Debugger.removeBreakpoint", removed, breakpointId=stop[1])
        removed()

    def every(self, key, name, function, then):
        """Run this on everything of that kind in one world."""
        session, wrong = key[0], lambda reply: then(reply) if "error" in reply else None

        def kind(reply):
            wrong(reply)
            if "result" in reply:
                self.post(session, "Runtime.queryObjects", all_of_them,
                          prototypeObjectId=reply["result"]["result"].get("objectId", ""))

        def all_of_them(reply):
            wrong(reply)
            if "result" in reply:
                self.post(session, "Runtime.callFunctionOn", then, functionDeclaration=function, returnByValue=True,
                          objectId=reply["result"]["objects"]["objectId"], awaitPromise=function is ALIVE)

        self.post(session, "Runtime.evaluate", kind, expression=f"self.{name}.prototype", silent=True,
                  uniqueContextId=self.worlds.get(key, {}).get("uniqueId", ""))

    def post(self, session, method, then=None, **params):
        self.client.post(method, params, session, then)

    # -------------------------------------------------------------------------------- what is heard
    def hear(self, method, params, session):
        if method.startswith("Network.web"):
            return self.traffic(method.removeprefix("Network."), params["requestId" if "requestId" in params else "transportId"], session)
        if method == "Runtime.executionContextCreated":
            world = params["context"]
            aux = world.get("auxData") or {}
            # What a tab begins with is empty, and belongs to the page that opened it.
            key, empty = (session, world["id"]), session in self.unborn
            # Of a shared worker Chromium says the whole address of its script.
            site = "/".join(world["origin"].split("/")[:3])
            self.worlds[key] = dict(uniqueId=world["uniqueId"], site=site, frame=aux.get("frameId"),
                                    late=self.gate.during and self.gate.left,
                                    secure=world["origin"].startswith(("https:", "http://localhost", "http://127.0.0.1")))
            if aux.get("isDefault", True):
                self.arm(key, late=empty and bool(aux))
        elif method == "Runtime.executionContextDestroyed":
            self.forget(lambda key: key == (session, params["executionContextId"]))
        elif method in ("Runtime.executionContextsCleared", "Inspector.targetCrashed"):
            self.gone(session)
            self.forget(lambda key: key[0] == session)
        elif method == "Target.detachedFromTarget":
            self.gone(params["sessionId"])
            self.forget(lambda key: key[0] == params["sessionId"])
            self.unborn.pop(params["sessionId"], None)
        elif method == "Debugger.scriptParsed":
            self.scripts[session, params["scriptId"]] = session, params["executionContextId"]
        elif method == "Debugger.paused":
            self.paused(params, session)

    def gone(self, session):
        """A page that is replaced while it stands still at a call makes that call, and nobody hears of it."""
        self.slip |= self.standing.pop(session, {}).get("why") in ("call", "again", "over", "fails")

    def forget(self, gone):
        for key in [key for key in self.worlds if gone(key)]:
            self.arming.pop(key, None)
            self.asking.pop(key, None)
            self.over.add(key)
            if not self.gate.during:
                del self.worlds[key]
        self.turn()

    def traffic(self, what, number, session):
        """What Chromium says of connections, as it happens: the net under all the stops."""
        gate = self.gate
        if what in ("webSocketCreated", "webTransportCreated"):
            if not self.take(session, "open") and gate.holding and not self.free(session):
                self.strange.add(number)
        elif what in ("webSocketClosed", "webTransportClosed", "webSocketFrameError"):
            self.strange.discard(number)
            # Nobody knows whether what a person said yes to arrived.
            self.slip |= number in self.spoke
        elif what in ("webSocketWillSendHandshakeRequest", "webTransportConnectionEstablished"):
            self.slip |= number in self.strange
        elif what == "webSocketFrameSent":
            known = self.take(session, "say")
            if self.free(session):
                self.spoke.add(number)
            else:
                self.slip |= gate.holding and not known
        gate.last = time.monotonic()

    def take(self, session, what):
        left = self.let.get((session, what), 0)
        self.let[session, what] = max(0, left - 1)
        return left > 0

    # -------------------------------------------------------------------------------- a page that stands still
    def paused(self, params, session):
        top, was = params["callFrames"][0], self.standing.get(session)
        world = self.scripts.get((session, top["location"]["scriptId"]))
        stop = next((self.stops[session, one] for one in params.get("hitBreakpoints") or []
                     if (session, one) in self.stops), None)
        self.gate.last = time.monotonic()
        if was and was["why"] == "again":
            # Newer ones are back at the first line, older ones at the call once more, where it is too late to end.
            # Told to end and then to begin again, the function ends as it begins.
            was["why"] = "over"
            self.post(session, "Runtime.terminateExecution", lambda reply: self.ended(session, was, reply))
            self.restart(session, was, top["callFrameId"])
        elif was and was["why"] == "over" and stop:
            self.fail(session, was)
        elif stop:
            self.standing[session] = dict(why="call", name=stop[0], of=stop[1], world=world,
                                          frame=top["callFrameId"] if top.get("canBeRestarted") else None)
            self.turn()
        elif top["functionName"] in (self.word, f"{self.word}late"):
            self.post(session, "Debugger.evaluateOnCallFrame", callFrameId=top["callFrameId"], expression="stood = true")
            self.standing[session] = dict(why="new", world=world,
                                          late=self.gate.holding or top["functionName"] != self.word)
            self.asking.pop(world, lambda: None)()
            self.turn()
        else:
            # A stop of the page's own.
            self.go_on(session)

    def ended(self, session, one, reply):
        self.slip |= "error" in reply
        if self.standing.get(session) is one and one["why"] == "over":
            del self.standing[session]
            self.turn()

    def turn(self):
        for session, one in list(self.standing.items()):
            if one["why"] == "new":
                if one["world"] in self.arming and not self.closing:
                    continue
                if not one.pop("late") or self.closing or one["world"] not in self.worlds:
                    self.go_on(session)
                    continue
                # What came while the page stood still does not stop at the calls that are watched already. Nobody
                # says whether it did, so each one is watched anew.
                one["late"] = False
                self.arm(one["world"], late=True)
            elif one["why"] == "call":
                self.judge(session, one)
        # Told to begin while it stands still, a page would never move again.
        busy = set(self.standing) | {key[0] for key in self.arming}
        now = time.monotonic()
        for session in [one for one, until in self.unborn.items() if self.closing or until <= now and one not in busy]:
            del self.unborn[session]
            self.post(session, "Runtime.runIfWaitingForDebugger")

    def judge(self, session, one):
        if self.closing or self.gate.holding and not self.free(session):
            return self.cut(session, one)
        what = {SOCKET: "say", PEER: PEER}.get(one["name"], "open")
        self.let[session, what] = self.let.get((session, what), 0) + 1
        self.go_on(session)

    def cut(self, session, one):
        world = self.worlds.get(one["world"]) or dict(site="", late=False)
        site = world["site"] if world["site"].startswith("http") else self.gate.site
        # A page the gesture brought, in this tab or in another one, goes without: nobody is asked for it.
        brought = self.gate.root.get(session) in self.gate.opened
        self.gate.stop_line(site, world["late"] or brought, session)
        # A call out of another tab cannot begin again, and must not even be tried: see `fail`. Another tab may
        # share its process with the page of the gesture: while a call is ended there, one of this page is not stopped.
        if not one["frame"] or not one["world"] or self.shares(session, world):
            return self.fail(session, one)
        one["why"] = "again"
        # Ended right here, it would still make the call. So it begins again: see `paused`.
        self.restart(session, one, one["frame"])

    def shares(self, session, world):
        gate, root = self.gate, self.gate.root.get(session)
        return gate.elder(session) if gate.during else any(
            gate.root.get(key[0]) != root for key, one in self.worlds.items() if one.get("process") == world.get("process"))

    def restart(self, session, one, frame):
        def restarted(reply):
            if "error" in reply and self.standing.get(session) is one:
                self.fail(session, one)

        self.post(session, "Debugger.restartFrame", restarted, callFrameId=frame, mode="StepInto")

    def fail(self, session, one):
        """Chromium cannot begin every function again, and once it tried in vain, it stops at nothing any more.
        There the page goes on, but the call comes to nothing."""
        one["why"], name = "fails", one["name"]
        if name in (SOCKET, CHANNEL):
            # The line belongs to the world that calls, or to the one that the call was borrowed from.
            worlds = {one["world"], one["of"]} & self.worlds.keys()
            left = [len(worlds)]

            def closed(reply):
                self.slip |= "error" in reply
                left[0] -= 1
                if not left[0]:
                    self.go_on(session)

            for world in worlds:
                self.every(world, name.split(".")[0], CLOSE, closed)
        elif name in OPENS:
            self.offline[session] = time.monotonic()

            def offline(reply):
                self.slip |= "error" in reply
                self.go_on(session)

            self.post(session, "Network.emulateNetworkConditions", offline, offline=True, **ONLINE)
        else:
            self.slip = True
            self.go_on(session)

    def go_on(self, session):
        self.standing.pop(session, None)
        self.post(session, "Debugger.resume")

    # -------------------------------------------------------------------------------- how it ended
    def pause(self):
        """How long to wait before looking again: a page that stands still must not do so for long."""
        return 0.02 if self.talks else 0.002

    def settled(self):
        self.turn()
        return not self.standing and not self.unborn and not (self.strange and self.offline)

    def slipped(self):
        if self.unsure():
            return True
        if self.talks:
            return self.slip or bool(self.strange)
        if not self.slip:
            now = self.calls.counts()
            let = sum(count for (_, what), count in self.let.items() if what == PEER)
            self.slip = now is None or (len(now.keys() - self.before.keys()) > let
                         or any(now[name] > sent for name, sent in self.before.items() if name in now))
        # Where nothing can be seen of a connection, nobody can say that the message did not leave.
        unsure = self.keeps and isinstance(self.gate.wire, (Draft, Hand)) and not self.gate.wire.found
        return self.slip or bool(self.strange) or unsure

    def leaked(self):
        return self.slip or bool(self.strange)

    def online(self):
        """Once the call came to nothing, the page has its network again."""
        for session, since in list(self.offline.items()):
            if not self.strange and time.monotonic() >= since + OFFLINE_S:
                del self.offline[session]
                self.post(session, "Network.emulateNetworkConditions", offline=False, **ONLINE)

    def rest(self):
        """Wait until no page stands still."""
        end = time.monotonic() + END_S
        while self.client._sock and (self.turn() or self.standing) and time.monotonic() < end:
            self.client.call("Browser.getVersion")
            time.sleep(0.01)

    def close(self):
        """No page may stay behind standing still. Whatever still waits is stopped first."""
        self.closing = True
        try:
            self.rest()
        finally:
            for session in self.gate.sessions:
                self.post(session, "Debugger.disable")
            for session in self.offline:
                self.post(session, "Network.emulateNetworkConditions", offline=False, **ONLINE)
            if self.calls:
                self.calls.__exit__()
