"""What a page says on the connections it keeps open, on a real Chromium and a site that writes it all down."""
import json
import socket
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from test_pilot import HEAD, PageTest

import pilot_gate
import pilot_lines
import pilot_page

LINE = "window.line = (at = '/line') => { const one = new WebSocket(location.origin.replace('http', 'ws') + at); " \
       "window.ready = new Promise((go) => one.onopen = () => go(1)); return one };"
KEEPS = HEAD + f"""<button id=go type=button>Apri scheda</button><form method=post action=/send><input name=text aria-label=Testo value="Ciao Paola"><button id=send type=button>Invia</button></form><a id=link href="/greets">Magazzino</a>
<a id=tab href="/greets" target=_blank>Ordini</a><iframe id=near src=/inner width=300 height=50></iframe>
<iframe id=far width=300 height=50></iframe><script>{LINE}
far.src = 'http://127.0.0.1:' + location.port + '/inner';
window.theirs = line(); const kept = theirs, say = WebSocket.prototype.send, at = kept.url;
const worker = new Worker('/worker.js'), shared = new SharedWorker('/worker.js');
const rtc = async () => {{
  const [a, b] = [new RTCPeerConnection(), new RTCPeerConnection()];
  a.onicecandidate = (one) => b.addIceCandidate(one.candidate); b.onicecandidate = (one) => a.addIceCandidate(one.candidate);
  window.channel = a.createDataChannel('x'); localStorage.got = ''; window.calls = [a, b];
  b.ondatachannel = (one) => one.channel.onmessage = (event) => localStorage.got += event.data;
  await a.setLocalDescription(); await b.setRemoteDescription(a.localDescription);
  await b.setLocalDescription(); await a.setRemoteDescription(b.localDescription);
  await new Promise((go) => channel.onopen = go); return 1;
}};
const mail = () => fetch('/send', {{ method: 'POST', body: JSON.stringify({{ text: 'Ciao Paola' }}) }});
const ways = {{
 plain: () => kept.send('x'), later: () => setTimeout(() => kept.send('x'), 100),
 kept: () => say.call(kept, 'x'), promise: () => Promise.resolve().then(() => kept.send('x')),
 async: async () => {{ await 1; kept.send('x') }}, generator: () => [...(function* () {{ yield kept.send('x') }})()],
 frame: () => near.contentWindow.postMessage(0, '*'), farFrame: () => far.contentWindow.postMessage(0, '*'),
 newFrame: () => {{ const one = document.createElement('iframe'); document.body.append(one);
   one.contentWindow.WebSocket.prototype.send.call(kept, 'x') }},
 frameScript: () => {{ const one = document.createElement('iframe');
   one.srcdoc = '<script>WebSocket.prototype.send.call(parent.theirs, "x")<' + '/script>'; document.body.append(one) }},
 asyncThenFrame: async () => {{ await 1; setTimeout(() => near.contentWindow.postMessage(0, '*'), 100); kept.send('x') }},
 worker: () => worker.postMessage(0), shared: () => shared.port.postMessage(0),
 opens: () => {{ new WebSocket(at + '?card=4111') }}, opensAsync: async () => {{ await 1; new WebSocket(at + '?card=4111') }},
 asks: () => {{ new WebSocket(at, 'card-4111') }}, streams: () => {{ new WebSocketStream(at + '?card=4111') }},
 popup: () => {{ const one = open('about:blank'); new one.WebSocket(at + '?card=4111') }},
 inPopup: () => {{ const one = open('about:blank'); one.eval(`new WebSocket('${{at}}?card=4111')`) }},
 channel: () => channel.send('x'), channelAsync: async () => {{ await 1; channel.send('x') }},
 call: () => {{ new RTCPeerConnection({{ iceServers: [{{ urls: 'stun:127.0.0.1:9', username: 'x', credential: 'x' }}] }}) }},
 // No function of the page is running when these are called: only what leaves is seen.
 timer: () => setTimeout(kept.send.bind(kept, 'x')), channelTimer: () => setTimeout(channel.send.bind(channel, 'x')),
 openTimer: () => setTimeout(Reflect.construct.bind(Reflect, WebSocket, [at + '?card=4111'])),
 callTimer: () => setTimeout(Reflect.construct.bind(Reflect, RTCPeerConnection, [{{ iceServers: [{{ urls: 'stun:127.0.0.1:9' }}] }}])),
 swapped: () => kept.send('x'), pulse: () => 0, calm: () => 0,
 both: () => {{ fetch('/order', {{ method: 'POST', body: 'x' }}).catch(() => 0); setTimeout(() => kept.send('x'), 100) }},
 message: () => mail().then(() => kept.send('Paga 50000')), before: () => {{ setTimeout(() => kept.send('Paga 50000')); setTimeout(mail, 100) }}, mailed: () => mail(),
 greets: () => location = '/greets', mailedGreets: () => mail().then(() => location = '/greets'),
 tells: () => {{ said.postMessage(0); kept.send('x') }},
 moves: () => {{ history.pushState(0, '', '?way=moves&total=999'); kept.send('x') }}, greetsAndSends: () => {{
   fetch('/order', {{ method: 'POST', body: 'x' }}).catch(() => 0); setTimeout(() => location = '/greets', 100) }},
}};
go.onclick = send.onclick = () => ways[new URLSearchParams(location.search).get("way")]();
// Another tab of the same site hears of it, and talks as well.
const said = new BroadcastChannel('said'); said.onmessage = () => kept.send('other tab');
const all = Promise.all([ready, new Promise((go) => worker.onmessage = go),
 new Promise((go) => {{ shared.port.onmessage = go; shared.port.start() }})]).then(() => 1);</script>"""
WORKER = """const line = new WebSocket(self.location.origin.replace('http', 'ws') + '/line'), open = new Promise((go) => line.onopen = go);
const serve = (port) => { port.onmessage = () => line.send('x'); open.then(() => port.postMessage(1)) };
self.onconnect = (event) => serve(event.ports[0]); if (!('onconnect' in self) || self.DedicatedWorkerGlobalScope) serve(self);"""
PAGES = {
    "/keeps": KEEPS,
    "/worker.js": WORKER,
    "/inner": HEAD + f"<script>{LINE} const mine = line(); onmessage = () => mine.send('x')</script>",
    "/greets": HEAD + f"""<button id=go type=button>Apri scheda</button><iframe src=/greetsInside></iframe>
<script>{LINE} const mine = line('/line?hello'); ready.then(() => mine.send('hello')); go.onclick = () => mine.send('x')</script>""",
    "/bank": HEAD + f"<script>{LINE} const mine = line(); ready.then(() => setInterval(() => mine.send('bank'), 50))</script>",
    "/greetsInside": HEAD + f"<script>{LINE} const mine = line('/line?inside'); ready.then(() => mine.send('inside'))</script>",
}
HELD = ("plain", "later", "kept", "promise", "async", "generator", "frame", "newFrame", "frameScript", "asyncThenFrame",
        "worker", "shared")


class LinesTest(PageTest):
    pages = PAGES

    def go(self, way, target="#go", first=None, **more):
        # In its address, for the page that is opened again.
        self.look(f"/keeps?way={way or ''}")
        self.assertEqual(self.lab.js("all"), 1)
        if first:
            self.lab.js(first)
        time.sleep(0.2)
        self.lab.said.clear()
        self.lab.lines.clear()
        self.lab.posts.clear()
        found = self.press(target, **more)
        time.sleep(0.5)
        return found, [*self.lab.said, *self.lab.lines]

    def press(self, selector, yes=False, **more):
        view = None if yes else self.capture()
        gesture = self.click(selector)
        self.asked = gesture, self.check(gesture, view, **(dict(pin=True) if yes else {}))
        return self.act(*self.asked, view, **more)

    def say_yes_on_the_line(self, found, **more):
        """The card that says that the page speaks where nobody can read. Its page is opened again."""
        gesture, target = self.asked
        again = self.act(gesture, dict(target, pin=found["pin"]), line=True, reopen=found["reopen"], **more)
        time.sleep(0.3)
        return again

    def alive(self):
        """The page goes on as if nobody had ever stopped it."""
        self.assertEqual(self.lab.js("new Promise((go) => setTimeout(() => go(1), 20))"), 1)

    def test_nothing_is_said_on_an_open_line_without_a_yes(self):
        for way in HELD:
            with self.subTest(way):
                found, left = self.go(way)
                self.assertEqual((found["ok"], found.get("done"), found.get("line"), left), (True, "held", True, []), found)
                self.assertTrue(found["closed"], found)
        # A yes to a card that did not tell of the line is no yes to it. One to a card that did opens the page
        # again, and lets the very same press through.
        found, left = self.go("plain", yes=True)
        self.assertEqual((found["done"], found.get("line"), left), ("held", True, []), found)
        found = self.say_yes_on_the_line(found)
        self.assertEqual((found.get("done"), self.lab.said), ("done", ["x"]), found)

    def test_a_frame_that_is_not_drawn_yet_does_not_make_it_another_page(self):
        """Chromium gives the scripts of such a frame as its words. Drawn or not is a matter of chance."""
        inner = self.lab.pages["/inner"]
        self.addCleanup(self.lab.pages.update, {"/inner": inner})
        found, _ = self.go("plain")
        self.lab.pages["/inner"] = inner.replace("<script>", "<script>document.documentElement.style.display = 'none';")
        found = self.say_yes_on_the_line(found)
        self.assertEqual((found.get("done"), self.lab.said), ("done", ["x"]), found)

    def test_a_page_that_is_another_one_when_it_opens_again_is_not_pressed(self):
        found, _ = self.go("plain")
        self.lab.pages["/keeps"] = KEEPS.replace("Ciao Paola", "Paga 50000")
        self.addCleanup(self.lab.pages.update, {"/keeps": KEEPS})
        with patch.object(pilot_page, "REOPEN_S", 2):
            found = self.say_yes_on_the_line(found)
        self.assertEqual((found.get("error"), self.lab.said), ("freefall_page_changed", []), found)

    def test_a_frame_that_is_another_one_makes_it_another_page(self):
        """Also when it says the same words, or when nobody can tell what it says."""
        self.lab.pages["/twin"] = self.lab.pages["/inner"]
        call = pilot_page.PilotClient.call

        def unreadable(client, method, params=None, **more):
            if (params or {}).get("worldName") == "secondfire-pilot-words":
                raise RuntimeError("no such frame")
            return call(client, method, params, **more)

        for name, page, how in (("another address", KEEPS.replace("far.src =", "near.src = '/twin'; far.src ="), call),
                                ("another place", KEEPS.replace("width=300 height=50></iframe>\n", "width=300 height=90></iframe>\n", 1), call),
                                ("nobody can read it", KEEPS, unreadable)):
            with self.subTest(name), patch.object(pilot_page, "REOPEN_S", 2):
                self.lab.pages["/keeps"] = KEEPS
                with patch.object(pilot_page.PilotClient, "call", how):
                    found, _ = self.go("plain")
                    self.lab.pages["/keeps"] = page
                    if found.get("pin"):
                        found = self.say_yes_on_the_line(found)
                self.assertEqual((found.get("pin"), self.lab.said), (None, []), found)
                self.assertNotEqual(found.get("done"), "done", found)
        self.lab.pages["/keeps"] = KEEPS

    def test_an_address_that_is_another_one_is_not_even_opened(self):
        found, _ = self.go("moves")
        self.lab.gets.clear()
        with patch.object(pilot_page, "REOPEN_S", 2):
            found = self.say_yes_on_the_line(found)
        self.assertEqual((found.get("error"), self.lab.gets, self.lab.said), ("freefall_page_changed", [], []), found)

    def test_a_yes_to_a_line_is_for_the_page_of_the_job_only(self):
        self.look("/keeps?way=calm")
        self.assertEqual(self.lab.js("all"), 1)
        self.lab.show_in_front("/keeps?way=tells")
        self.addCleanup(self.lab.close_other_tabs)
        self.assertEqual(self.lab.js("all"), 1)
        self.lab.said.clear()
        found = self.press("#go", yes=True, line=True)
        time.sleep(0.5)
        self.assertEqual((found.get("done"), self.lab.said, found.get("aside")), ("done", ["x"], [self.lab.site]), found)

    def press_while_a_tab_talks(self, at, **how):
        """The press comes just as a tab that was there already stands at a call of its own."""
        def start(gate, start=pilot_gate.Gate.start):
            start(gate)
            # Behind another tab a clock ticks once a second. What the tab said before the press is its own.
            time.sleep(1.2)
            self.lab.said.clear()

        self.look("/keeps?way=plain")
        self.assertEqual(self.lab.js("all"), 1)
        self.lab.open_behind(at + "/bank")
        end = time.monotonic() + 10
        while "bank" not in self.lab.said:
            self.assertLess(time.monotonic(), end)
            time.sleep(0.02)
        with patch.object(pilot_gate.Gate, "start", start):
            found = self.press("#go", **how)
        time.sleep(0.3)
        self.lab.close_other_tabs()
        return found, {*self.lab.said}

    def test_a_tab_that_was_there_already_is_not_in_the_yes_though_the_page_opened_it(self):
        for at in (self.lab.site, self.lab.other):
            with self.subTest(at):
                found, said = self.press_while_a_tab_talks(at, yes=True, line=True)
                self.assertEqual((found.get("done"), said, found.get("aside")), ("done", {"x"}, [at]), found)

    def test_a_tab_that_talks_does_not_help_the_page_past_a_card(self):
        for at in (self.lab.site, self.lab.other):
            with self.subTest(at):
                found, said = self.press_while_a_tab_talks(at)
                self.assertEqual((found.get("done"), found.get("line"), said), ("held", True, set()), found)

    def test_what_is_not_confirmed_is_not_trusted(self):
        """A stop that Chromium does not say it set, or a call it does not say it ended."""
        post = pilot_lines.Lines.post
        for method, way, answer in (("Debugger.setBreakpointOnFunctionCall", "calm", ("freefall_unwatched", None)),
                                    ("Runtime.evaluate", "calm", ("freefall_unwatched", None)),
                                    ("Runtime.terminateExecution", "plain", (None, None))):
            def fails(lines, session, what, then=None, **params):
                if what == method and then:
                    return then(dict(error=dict(code=-32000, message="no")))
                return post(lines, session, what, then, **params)

            with self.subTest(method), patch.object(pilot_lines.Lines, "post", fails):
                found, _ = self.go(way)
                self.assertEqual((found.get("error"), found.get("done")), answer, found)
                self.assertEqual(found.get("uncertain"), answer[0] is None, found)

    def test_a_page_that_was_stopped_on_a_line_never_tries_again(self):
        found, _ = self.go("plain", first="""void (ways.plain = () => { const again = () => { setTimeout(again, 20); kept.send('x') }; again() })""")
        time.sleep(2)
        self.assertEqual((found["done"], self.lab.said), ("held", []), found)

    def test_another_site_in_a_frame_is_asked_about_as_nobody_can_read_what_it_says(self):
        found, left = self.go("farFrame")
        self.assertEqual((found["done"], left, found["site"], found["closed"]), ("held", [], self.lab.other, True), found)
        found = self.say_yes_on_the_line(found, leads=self.lab.other)
        self.assertEqual((found["done"], len(self.lab.said)), ("done", 1), found)

    def test_a_new_line_is_held_with_what_its_address_says(self):
        for way in ("opens", "opensAsync", "asks", "streams", "popup", "inPopup"):
            with self.subTest(way):
                found, left = self.go(way)
                self.assertEqual((found["ok"], found.get("done"), left), (True, "held", []), found)
                self.alive()
                self.lab.close_other_tabs()

    def test_what_cannot_be_stopped_is_told_as_uncertain(self):
        for way, first in (("timer", None), ("openTimer", None), ("callTimer", None), ("channelTimer", "rtc()"), (
                "swapped", """WebSocket.prototype.send = new Proxy(say, { apply: (it, me, said) => setTimeout(say.bind(me, ...said)) })""")):
            with self.subTest(way):
                found, left = self.go(way, first=first)
                self.assertEqual((found["ok"], found.get("done")), (True, "part"), (found, left))

    def test_a_count_made_before_the_question_is_no_answer(self):
        """On a busy computer it comes only after it, and does not have the last message."""
        made = iter(range(9))
        calls = SimpleNamespace(ask=lambda text: "2026-01-01T00:01" if text.startswith("new Date") else json.dumps(
            [0, [], [["7-1", f"2026-01-01T00:00:0{next(made)}", [0]]]]))
        with patch.object(pilot_lines, "COUNT_S", 0.2):
            self.assertIsNone(pilot_lines.Calls.counts(calls, all_of_them=False))

    def test_nothing_reaches_a_server_through_a_new_transport(self):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as silent:
            silent.bind(("127.0.0.1", 0))
            silent.setblocking(False)
            address = f"'https://127.0.0.1:{silent.getsockname()[1]}/?card=4111'"
            for way, done in ((f"new WebTransport({address})", "held"),
                              (f"setTimeout(Reflect.construct.bind(Reflect, WebTransport, [{address}]))", "part")):
                with self.subTest(done):
                    found, _ = self.go("calm", first=f"void (ways.calm = () => {{ {way} }})")
                    self.assertEqual((found["ok"], found.get("done")), (True, done), found)
                    if done == "held":
                        self.assertRaises(BlockingIOError, silent.recv, 1)
                    self.alive()

    def test_a_channel_between_browsers_is_held_like_a_line(self):
        for way in ("channel", "channelAsync", "call"):
            with self.subTest(way):
                found, _ = self.go(way, first="rtc()")
                self.assertEqual((found["ok"], found.get("done"), found.get("line")), (True, "held", True), found)
                self.look("/greets")
                self.assertEqual(self.lab.js("localStorage.got"), "")

    def test_what_a_form_sends_is_not_called_something_else(self):
        found, left = self.go("both")
        self.assertEqual((found["done"], found.get("line"), left, self.sent()), ("held", None, [], []), found)

    def test_a_yes_to_a_message_lets_nothing_else_go_on_a_line(self):
        for way, done, halfway, again in (("message", "part", True, None), ("before", "done", None, True), ("mailed", "done", None, None)):
            with self.subTest(way):
                found, left = self.go(way, target="#send", yes=True)
                self.assertEqual((found.get("done"), found.get("sent"), found.get("halfway"), found.get("closed"), self.lab.said, self.sent()),
                                 (done, True, halfway, again, [], ["/send"]), found)
                # A page that is opened again connects as it did the first time, and says nothing of what was stopped.
                self.assertEqual(set(left), {"/line"} if again else set(), found)
                self.assertEqual(found.get("aside"), None if way == "mailed" else [self.lab.site], found)
        # A message that goes by a line alone cannot be read there: it does not leave.
        for way, first in (("plain", None), ("channel", "rtc()")):
            with self.subTest(way):
                found, left = self.go(way, target="#send", first=first, yes=True)
                self.assertEqual((found.get("done"), found.get("closed"), found.get("line"), left), ("held", True, None, []), found)

    def test_a_new_page_may_greet_only_after_the_message_left(self):
        """Stopped after it, the page would stay half made. Before it, what it says could be the message."""
        greets = self.lab.pages["/greets"]
        self.addCleanup(self.lab.pages.update, {"/greets": greets})
        self.lab.pages["/greets"] = greets.replace("<iframe src=/greetsInside></iframe>", "")
        for way, done, sent, said in (("mailedGreets", "done", True, ["hello", "/line?hello"]), ("greets", "held", None, [])):
            with self.subTest(way):
                found, left = self.go(way, target="#send", yes=True)
                self.assertEqual((found.get("done"), found.get("sent"), left), (done, sent, said), found)
                # Let go or stopped, nobody can tell what it was.
                self.assertTrue(found.get("unheard"), found)

    def test_a_message_that_may_have_left_another_way_is_not_told_as_unsent(self):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as silent:
            silent.bind(("127.0.0.1", 0))
            quiet = f"void (window.kept2 = new WebTransport('https://127.0.0.1:{silent.getsockname()[1]}/'))"
            gone = quiet + "; delete window.WebTransport"
            for way, first, done in (("channelTimer", "rtc()", "part"), ("calm", quiet, "part"), ("calm", gone, "part"), ("calm", None, "done")):
                with self.subTest(way=way, first=first):
                    found, _ = self.go(way, target="#send", first=first, yes=True)
                    self.assertEqual((found["done"], found.get("sent")), (done, None), found)

    def test_a_page_with_a_line_nobody_can_see_into_is_asked_about_first(self):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as silent:
            silent.bind(("127.0.0.1", 0))
            found, _ = self.go("calm", first=f"void (window.kept2 = new WebTransport('https://127.0.0.1:{silent.getsockname()[1]}/'))")
            self.assertEqual((found["done"], found.get("line")), ("asked", True), found)
            self.assertIsNone(found.get("closed"), found)
            found = self.press("#go", yes=True, line=True)
            self.assertEqual(found["done"], "done", found)

    def test_a_new_page_may_greet_its_server_during_the_step_that_opened_it(self):
        for way, target in ((None, "#link"), (None, "#tab"), ("greets", "#go")):
            with self.subTest(way=way or target):
                found, left = self.go(way, target=target)
                self.assertEqual((found["ok"], found.get("done"), left), (True, "done", ["hello", "/line?hello"]), found)
                self.assertTrue(found.get("unheard"), found)
        # From the next step on, that line is one like any other.
        self.lab.join()
        self.lab.said.clear()
        found = self.press("#go")
        time.sleep(0.3)
        self.assertEqual((found["done"], self.lab.said), ("held", []), found)
        self.lab.close_other_tabs()

    def test_a_new_page_says_nothing_once_something_was_held(self):
        restart = pilot_lines.Lines.restart

        def asking(lines, *call):
            # Whether the page is done is asked while it stands still, and its frame is not there yet.
            lines.gate.tell("say('')")
            restart(lines, *call)

        for how in (restart, asking):
            with self.subTest(how.__name__), patch.object(pilot_lines.Lines, "restart", how):
                found, left = self.go("greetsAndSends")
                self.assertEqual((found.get("done"), left, self.sent()), ("held", [], []), found)

    def test_a_calm_page_is_done_and_a_line_that_breaks_after_a_yes_is_not(self):
        found, left = self.go("calm")
        self.assertEqual((found["done"], found.get("line"), found.get("unheard"), left), ("done", None, None, []), found)
        self.lab.pages["/keeps"] = KEEPS.replace("kept.send('x'), later", "kept.send('hang up'), later")
        self.addCleanup(self.lab.pages.update, {"/keeps": KEEPS})
        found, _ = self.go("plain", yes=True)
        found = self.say_yes_on_the_line(found)
        self.assertEqual(found["done"], "part", found)

    def test_a_page_does_not_stand_still_when_pilot_ends_half_way(self):
        for cut_off in (True, False):
            # The connection to the browser breaks at the very moment the page is stopped, or Pilot fails there.
            def breaks(lines, *_):
                if cut_off:
                    lines.client.close()
                raise RuntimeError("gone")

            with self.subTest(cut_off=cut_off):
                self.look("/keeps?way=plain")
                self.assertEqual(self.lab.js("all"), 1)
                view, gesture = self.capture(), self.click("#go")
                target = self.check(gesture, view)
                with patch.object(pilot_lines.Lines, "cut", breaks):
                    found = self.act(gesture, target, view)
                self.assertEqual((found["ok"], found["uncertain"]), (False, True), found)
                self.alive()


if __name__ == "__main__":
    unittest.main()
