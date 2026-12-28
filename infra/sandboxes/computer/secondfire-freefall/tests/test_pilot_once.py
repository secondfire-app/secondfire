"""One yes, one request at the site: not again by the browser, and not again by the page. On a real Chromium.

Chromium sends a request again by itself when it went out on a connection that was there before, and that one breaks
before the answer. Nobody is told, so nothing but a new connection keeps it from that.
"""
import json
import time
import unittest
from unittest.mock import patch

import pilot_lab
from test_pilot import HEAD
import pilot_gate
from pilot_client import PilotClient
from pilot_send import FreshConnections
from test_pilot_send import Line, SendTest, Site

GO = HEAD + "<button id=go type=button>Invia</button><iframe id=near src=/quiet></iframe>"
SEND = "const send = (at = self) => at.fetch('/send', { method: 'POST', body: 'invia' });"
# Who sends the very same once more after the site had the first one.
AGAIN = {
    "fetch": "send()",
    "beacon": "navigator.sendBeacon('/send', 'invia')",
    "frame": "send(near.contentWindow)",
    "worker": "new Worker('/worker.js')",
    "service": "navigator.serviceWorker.ready.then(({ active }) => active.postMessage(1))",
}


class Slow(Site):
    """A site that takes a moment for a message, and writes down when it answered."""

    def reply(self, *args):
        if self.command == "POST":
            self.gets.append("message")
            time.sleep(0.5)
            self.gets.append("answer")
        super().reply(*args)

    def do_POST(self):
        if self.path != "/itself":
            return super().do_POST()
        self.posts.append((self.path, self.rfile.read(int(self.headers["Content-Length"])).decode()))
        self.send_response(307 if len(self.posts) == 1 else 200)
        self.send_header("Location", self.path)
        self.send_header("Content-Length", "0")
        self.end_headers()


class OnceTest(SendTest):
    pages = {
        **{f"/{way}": GO + f"<script>{SEND} go.onclick = () => send().then(() => {{ {again} }})</script>" for way, again in AGAIN.items()},
        "/goes-back": GO + "<script>go.onclick = () => fetch('/itself', { method: 'POST', body: 'invia' }).catch(() => 0)</script>",
        "/reads": GO + f"<script>{SEND} go.onclick = () => send(); setInterval(() => fetch('/news'), 20)</script>",
        "/quiet": HEAD, "/news": HEAD,
        "/worker.js": SEND + "send()", "/service.js": SEND + "onmessage = (event) => event.waitUntil(send())",
    }

    @classmethod
    def setUpClass(cls):
        with patch.object(pilot_lab, "Handler", Slow), patch("test_pilot_send.Site", Slow):
            super().setUpClass()

    def card(self, path, ready=""):
        """The page's request waits, and a person reads all of it."""
        self.look(path)
        if ready:
            self.lab.js(ready)
        self.lab.posts.clear()
        view, gesture = self.capture(), self.click("#go")
        found = self.act(gesture, self.check(gesture, view), view)
        self.stopped(found, self.sent())
        self.lab.gets.clear()
        return found["hand"]

    def test_the_same_once_more_stays_and_nobody_says_that_it_went_well(self):
        service = "navigator.serviceWorker.register('/service.js').then(() => navigator.serviceWorker.ready).then(() => 1)"
        for way in (*AGAIN, "goes-back"):
            with self.subTest(way):
                hand = self.card("/" + way, service if way == "service" else "")
                found, left = self.say_yes_to(hand)
                self.assertEqual((found.get("done"), found.get("halfway"), len(left)), ("part", None, 1), (found, left))
                self.closes()

    def test_nothing_else_leaves_before_the_site_answered(self):
        """It would open a connection, and the message could end up on that one."""
        found, left = self.say_yes_to(self.card("/reads"))
        at = self.lab.gets.index("message")
        self.assertEqual((found.get("done"), left, self.lab.gets[at:][1:3]), ("done", ["/send"], ["answer", "/news"]), found)

    def test_a_browser_that_does_not_say_that_its_connections_are_closed_sends_nothing(self):
        hand = self.card("/reads")
        with self.lab.turns:
            self.lab.hold.gate.fresh_connections.ask("self.cr = Object.freeze({}); 1")
        found, left = self.say_yes_to(hand)
        self.assertEqual((found.get("error"), found.get("uncertain"), left), ("freefall_repeats", False, []), found)

    def test_nothing_leaves_once_the_time_to_get_ready_is_over(self):
        """However late the browser says it: by then another connection may be there."""
        ask, late = FreshConnections.ask, []

        def closes(connections, expression, *within):
            said = ask(connections, expression, *within)
            if late:
                time.sleep(late.pop())
            return said
        hand = self.card("/reads")
        with patch.object(FreshConnections, "ask", closes), patch.object(pilot_gate, "CUT_S", 1.2):
            late.append(1.3)
            found, left = self.say_yes_to(hand)
        self.assertEqual((found.get("error"), found.get("uncertain"), left, late), ("freefall_repeats", False, [], []), found)

    def test_only_a_request_that_was_surely_taken_back_did_not_leave(self):
        """When the browser loses the page as it is told to send, it may have sent: before that word, or after it."""
        for leaves in (False, True):
            with self.subTest(leaves):
                hand, call = self.card("/reads"), PilotClient.call

                def lost(client, method, *args, **more):
                    if method != "Fetch.continueRequest":
                        return call(client, method, *args, **more)
                    if leaves:
                        call(client, method, *args, **more)
                    raise RuntimeError(f"{method} failed: {{'code': -32001, 'message': 'Session with given id not found.'}}")
                with patch.object(PilotClient, "call", lost):
                    found, _ = self.say_yes_to(hand)
                self.assertEqual((found["ok"], found.get("uncertain")), (False, True), found)
                self.lab.end()


class BusyLineTest(SendTest):
    """The line breaks after the message, on a page that loads something all the time."""

    def setUp(self):
        super().setUp()
        self.line = Line(0)
        self.home, self.lab.site = self.lab.site, f"http://localhost:{self.line.port}"
        self.sites, self.lab.sites = self.lab.sites, [self.lab.site]

    def tearDown(self):
        self.lab.site, self.lab.sites = self.home, self.sites
        self.line.server.close()

    def test_a_line_that_gets_free_right_before_it_is_not_used(self):
        """A busy one has to go too: when its read ends after the closing, the message would find it there."""
        target = self.asked()
        self.lab.js("void fetch('/busy').catch(() => 0)")
        self.assertTrue(self.line.busy.wait(10))
        self.line.way, ask = "after", FreshConnections.ask

        def closes(connections, expression, *within):
            said = ask(connections, expression, *within)
            if "Socket" in expression:
                self.line.free.set()
                time.sleep(0.3)
            return said
        with patch.object(FreshConnections, "ask", closes):
            found, _ = self.say_yes(target)
        time.sleep(1)
        self.assertTrue(self.line.free.is_set())
        self.assertEqual((found.get("done"), self.line.got), ("part", ["/send"]), json.dumps(found))

    def test_a_page_that_never_rests_sends_it_once(self):
        for load in ("setInterval(() => fetch('/keep'), 5)",
                     "setInterval(() => document.head.append(Object.assign(document.createElement('link'), { rel: 'preconnect', href: location.origin })), 5)"):
            with self.subTest(load):
                self.line.way = "whole"
                target = self.asked()
                self.lab.js(f"void {load}")
                self.line.way = "after"
                self.line.got.clear()
                found, _ = self.say_yes(target)
                time.sleep(1)
                self.assertEqual((found.get("done"), self.line.got), ("part", ["/send"]), json.dumps(found))


for case in (OnceTest, BusyLineTest):
    for name in [name for name in dir(SendTest) if name.startswith("test_") and name not in vars(case)]:
        setattr(case, name, None)

if __name__ == "__main__":
    unittest.main()
