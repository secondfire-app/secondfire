"""One yes, one request at the site: the page does not send it again. For the browser, see test_pilot_way."""
import socket
import threading
import time
import unittest
from unittest.mock import patch

import pilot_lab
from test_pilot import HEAD
import page_secrets
import pilot_client
from pilot_client import PilotClient, Repeats
from test_pilot_send import SendTest, Site, late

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

    def test_the_word_that_sends_is_not_written_once_the_time_is_over(self):
        hand = self.card("/fetch")
        with late():
            found, left = self.say_yes_to(hand)
        self.assertEqual((found.get("error"), found.get("uncertain"), left), ("freefall_repeats", False, []), found)

    def test_a_word_that_broke_off_leaves_a_doubt(self):
        """Nobody knows any more what the browser does with the request on hold."""
        hand, client = self.card("/fetch"), self.lab.hold.client
        write, line, words = page_secrets.CdpClient._send, client._sock.sock, []

        class Half:
            def sendall(self, data):
                if b"Fetch.continueRequest" in words[-1]:
                    raise TimeoutError("timed out")
                line.sendall(data)

            def __getattr__(self, name):
                return getattr(line, name)

        def said(client, opcode, payload):
            words.append(payload)
            write(client, opcode, payload)
        with self.lab.turns:
            with patch.object(page_secrets.CdpClient, "_send", said), patch.object(client._sock, "sock", Half()):
                found, _ = self.say_yes_to(hand)
            with self.assertRaisesRegex(RuntimeError, "Nothing more"):
                client.call("Browser.getVersion")
            # Nothing of it was written here, so the next test may go on with the same browser.
            client.broken = False
        self.assertEqual((found["ok"], found.get("uncertain")), (False, True), found)
        self.lab.end()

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


class WordTest(unittest.TestCase):
    def client(self):
        """One that talks to a browser which says nothing by itself, and has half a second."""
        line, browser = socket.socketpair()
        self.addCleanup(line.close)
        self.addCleanup(browser.close)
        line.settimeout(4)
        client = PilotClient("ws://localhost/")
        client._sock, client.end = pilot_client.Line(line, client), time.monotonic() + 0.5
        return client, browser

    def test_a_word_that_took_too_long_to_get_ready_is_not_written(self):
        """And nothing speaks against the next one, which may close the page."""
        client, browser = self.client()
        make = page_secrets.os.urandom
        with patch.object(page_secrets.os, "urandom", lambda size: time.sleep(0.6) or make(size)), self.assertRaises(Repeats):
            client.post("Fetch.continueRequest", {}, None)
        browser.setblocking(False)
        self.assertRaises(BlockingIOError, browser.recv, 1)
        self.assertFalse(client.broken)
        client.end = None
        client.post("Page.close", {}, None)
        self.assertGreater(len(browser.recv(100)), 1)

    def test_an_answer_that_comes_in_drops_has_the_same_end(self):
        client, browser = self.client()
        over = threading.Event()
        self.addCleanup(over.set)

        def drops():
            for byte in b"\x81\x7d" + b" " * 100:
                if over.wait(0.1):
                    return
                browser.sendall(bytes([byte]))
        threading.Thread(target=drops, daemon=True).start()
        began = time.monotonic()
        self.assertRaises((TimeoutError, Repeats), client.call, "Browser.getVersion", timeout_s=4)
        self.assertLess(time.monotonic() - began, 1)

    def test_one_end_holds_for_what_is_written_and_for_what_is_read(self):
        """Against a browser that neither answers nor takes in what it is told."""
        for size in (1, 1_000_000):
            with self.subTest(size):
                client, _browser = self.client()
                began = time.monotonic()
                with self.assertRaises((TimeoutError, Repeats)):
                    client.call("Runtime.evaluate", {"expression": "x" * size}, timeout_s=4)
                self.assertLess(time.monotonic() - began, 2)
                self.assertEqual(client.broken, size > 1)


for name in [name for name in dir(SendTest) if name.startswith("test_") and name not in vars(OnceTest)]:
    setattr(OnceTest, name, None)

if __name__ == "__main__":
    unittest.main()
