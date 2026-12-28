"""The one way out, with a real Chromium: what it sends again by itself, and what would go around it."""
import asyncio
import contextlib
import json
import socket
import struct
import threading
import time
import unittest
from unittest.mock import patch

import pilot_lab  # noqa: F401  It finds the modules of the computer.
from test_pilot import HEAD, PageTest
from test_pilot_send import Line

import pilot_gate
import pilot_passage

FETCH = "void fetch('{}', {{ method: 'POST', body: 'b', {} }}).catch(() => 0)"
FORM = "document.body.innerHTML = '<form id=f method=post action={}><input name=a value=b></form>'; f.submit()"
# How a page sends something. The first one is what a script does most.
SENDS = {
    "fetch": FETCH.format("/send", ""),
    "keepalive": FETCH.format("/send", "keepalive: true"),
    "XHR": "(() => { const x = new XMLHttpRequest(); x.open('POST', '/send'); x.send('b') })()",
    "form": FORM.format("/send"),
    "led on": FETCH.format("/onward", ""),
    "form led on elsewhere": FORM.format("/away"),
}


class WayTest(PageTest):
    pages = {}

    def setUp(self):
        super().setUp()
        self.line = Line(0)
        self.addCleanup(self.line.server.close)
        self.home, self.sites = self.lab.site, self.lab.sites
        self.lab.site = f"http://localhost:{self.line.port}"
        self.other = self.line.away = self.lab.site.replace("localhost", "127.0.0.1")
        self.lab.sites = [self.lab.site, self.other]
        self.addCleanup(self.leave)

    def leave(self):
        self.lab.end()
        self.lab.site, self.lab.sites = self.home, self.sites

    def ready(self, how=""):
        """A page of the site, with connections that the browser keeps, there and at the other site."""
        self.line.way = "whole"
        self.line.pages["/go"] = HEAD + f"<button id=go type=button>Invia</button><script>go.onclick = () => {{ {how} }}</script>"
        # The browser keeps them apart for each site that a tab shows.
        for site in (self.other, self.lab.site):
            here, self.lab.site = self.lab.site, site
            self.look("/go")
            self.lab.js("Promise.all([1, 2, 3, 4].map((n) => fetch('/keep' + n).then((r) => r.text()))).then(() => 1)")
            self.lab.site = here
        self.line.got.clear()

    def copies(self, how):
        """How often it arrives, and what Pilot says of it once a person said yes."""
        self.ready(how)
        found = self.press("#go")
        self.line.way = "after"
        found, _ = self.say_yes_to(found["hand"])
        said = found.get("done"), found.get("halfway")
        self.lab.end()
        return self.arrived(), *said

    def arrived(self):
        """How often the last request of a send reaches the site."""
        return self.line.got.count("/send") + self.line.got.count("/last")

    def test_what_breaks_before_the_answer_is_not_sent_again(self):
        """Without the passage each of these reaches the site more than once."""
        for name, how in SENDS.items():
            with self.subTest(name):
                self.ready()
                self.line.way = "after"
                self.lab.js(f"{how}; 1")
                time.sleep(0.5)
                self.assertGreater(self.arrived(), 1)
                self.assertEqual(self.copies(how), (1, "part", None))

    def test_a_page_that_never_rests_sends_it_once(self):
        """Also when it opens connections all the time, or ahead."""
        for load in ("fetch('/keep').catch(() => 0)",
                     "document.head.append(Object.assign(document.createElement('link'), { rel: 'preconnect', href: location.origin }))"):
            with self.subTest(load):
                self.assertEqual(self.copies(f"setInterval(() => {load}, 5); {SENDS['fetch']}"), (1, "part", None))

    def reaches(self, *words):
        """A connection through the passage, as the browser has them."""
        line = socket.create_connection(("127.0.0.1", self.lab.way.port), timeout=3)
        self.addCleanup(line.close)
        for word in words:
            line.sendall(word)
            line.recv(10)
        return line

    def led_on(self, how):
        """The site is shut while a message is on its way, and more waits to go there. Then it sends the browser on."""
        way, held = self.lab.way, threading.Event()
        hello, copy = b"\5\1\0", b"POST /copy HTTP/1.1\r\nHost: a\r\nContent-Length: 0\r\n\r\n"
        wish = b"\5\1\0\3\x09localhost" + struct.pack("!H", self.line.port)
        carry, shut = way.carry, []

        async def slow(source, sink, up=None):
            while up and held.is_set() and up.client.getpeername() == waits:
                await asyncio.sleep(0.01)
            await carry(source, sink, up)
        self.ready(how)
        found = self.press("#go")
        held.set()
        way.carry, waits = slow, None
        self.addCleanup(setattr, way, "carry", carry)
        breaks, kept = self.reaches(hello, wish), socket.socket()
        kept.bind(("127.0.0.1", 0))
        waits = kept.getsockname()
        self.addCleanup(kept.close)
        kept.connect(("127.0.0.1", way.port))
        for word in (hello, wish):
            kept.sendall(word)
            kept.recv(10)
        began = self.reaches(hello)

        def leads():
            breaks.sendall(b"GET /keep HTTP/1.1\r\n\r\n")
            breaks.recv(10)
            breaks.close()
            kept.sendall(copy)
            time.sleep(0.3)
            shut.append(set(way.shut))
        self.line.leads = leads
        found, _ = self.say_yes_to(found["hand"])
        self.assertEqual(shut, [{("localhost", self.line.port)}])
        held.clear()
        with contextlib.suppress(OSError):
            began.sendall(wish + copy)
        time.sleep(0.3)
        self.assertNotIn("/copy", self.line.got)
        return found.get("done"), self.arrived(), set(way.shut)

    def test_a_site_that_is_shut_and_sends_the_browser_on_opens_with_nothing_old_in_it(self):
        # Nobody knows what another site makes of it.
        for how, done in (("led on", "done"), ("form led on elsewhere", "part")):
            with self.subTest(how):
                self.assertEqual(self.led_on(SENDS[how]), (done, 1, set()))
                self.lab.end()

    def test_a_site_that_closes_the_line_after_each_answer_goes_on(self):
        for name, done in (("form", "done"), ("led on", "done"), ("form led on elsewhere", "part")):
            with self.subTest(name):
                self.ready(SENDS[name])
                found = self.press("#go")
                self.line.closes = True
                found, _ = self.say_yes_to(found["hand"])
                self.lab.end()
                self.line.closes = False
                self.assertEqual((found.get("done"), self.arrived()), (done, 1))

    def test_each_step_opens_the_site_once(self):
        """Both the tab and the whole browser ask about it."""
        say, said = pilot_passage.Holder.say, []
        with patch.object(pilot_passage.Holder, "say", lambda holder, word: (said.append(word), say(holder, word))):
            for how, steps in (("/onward", 1), ("/away", 1), ("/twice", 2)):
                for sends in (FORM, FETCH):
                    if (how, sends) == ("/away", FETCH):
                        continue
                    with self.subTest(how=how, form=sends is FORM):
                        self.ready(sends.format(how, ""))
                        found = self.press("#go")
                        said.clear()
                        self.say_yes_to(found["hand"])
                        self.assertEqual(b"".join(said), b"S" + b"N" * steps + b"K")
                        self.lab.end()

    def gives_up(self, path, tab):
        """The page gives a request up, and only then the browser asks whether it may go. Whether it was let go."""
        hear, late, went = pilot_gate.Gate.hear, [], []

        def order(gate, method, params, session):
            if method == "Fetch.requestPaused" and params["request"]["url"].endswith(path) and bool(session) == tab and gate.out and not late:
                late.append((method, params, session))
                gate.client.post("Runtime.evaluate", {"expression": "stop.abort()"}, gate.main)
                return
            hear(gate, method, params, session)
            if late and method == "Network.loadingFailed" and params["requestId"] == late[0][1]["networkId"]:
                post = gate.client.post
                with patch.object(gate.client, "post", lambda word, *more, **how: (went.append(word), post(word, *more, **how))[1]):
                    hear(gate, *late[0])
        self.addCleanup(patch.stopall)
        patch.object(pilot_gate.Gate, "hear", order).start()
        return "self.stop = new AbortController(); " + FETCH.format("/onward", "signal: stop.signal"), went

    def test_a_step_that_broke_off_never_goes_on(self):
        for tab in (True, False):
            with self.subTest(tab=tab):
                how, went = self.gives_up("/last", tab)
                self.assertEqual(self.led_on(how), ("part", 0, {("localhost", self.line.port)}))
                self.assertEqual(went, ["Fetch.failRequest"])
                self.lab.end()
                patch.stopall()

    def test_a_request_that_broke_off_before_it_left_never_goes_on(self):
        how, went = self.gives_up("/onward", tab=False)
        self.ready(how)
        found, _ = self.say_yes_to(self.press("#go")["hand"])
        self.assertEqual((found.get("done"), self.line.got, went), ("part", [], ["Fetch.failRequest"]))

    def test_a_step_that_pilot_refuses_opens_nothing(self):
        """Asked to send the same message to another address, the browser does not get there."""
        self.assertEqual(self.led_on(FORM.format("/again")), ("part", 0, {("localhost", self.line.port)}))

    def test_nothing_goes_around_it(self):
        """WebRTC looks for a way of its own, over UDP."""
        self.ready()
        with contextlib.closing(socket.socket(socket.AF_INET, socket.SOCK_DGRAM)) as heard:
            heard.bind(("127.0.0.1", 0))
            heard.settimeout(1)
            found = self.lab.js("""(async () => {
              const line = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:PORT' }] }), found = [];
              line.onicecandidate = ({ candidate }) => candidate && found.push(candidate.candidate);
              line.createDataChannel('a');
              await line.setLocalDescription();
              await new Promise((go) => setTimeout(go, 1000));
              return JSON.stringify(found) })()""".replace("PORT", str(heard.getsockname()[1])))
            with self.assertRaises(TimeoutError):
                heard.recv(1)
        self.assertEqual(json.loads(found), [])

    def test_a_page_reaches_nothing_inside(self):
        self.ready()
        with contextlib.closing(socket.create_server(("127.0.0.1", 0))) as inside:
            inside.settimeout(1)
            address = f"http://localhost:{inside.getsockname()[1]}/"
            ask = f"void fetch('{address}', {{ mode: 'no-cors' }}).catch(() => 0)"
            self.lab.way.allows = pilot_passage.public
            try:
                self.lab.js(ask)
                with self.assertRaises(TimeoutError):
                    inside.accept()
            finally:
                self.lab.way.allows = lambda _address: True
            self.lab.js(ask)
            inside.accept()[0].close()


if __name__ == "__main__":
    unittest.main()
