"""The one way out, with a real Chromium: what it sends again by itself, and what would go around it. No job, no gate."""
import contextlib
import json
import socket
import time
import unittest

import pilot_passage
from pilot_lab import Lab
from test_pilot_send import Line

HEAD = "<!doctype html><title>Site</title><link rel=icon href=data:,>"
FETCH = "void fetch('{}', {{ method: 'POST', body: 'b', {} }}).catch(() => 0)"
FORM = "document.body.innerHTML = '<form id=f method=post action={}><input name=a value=b></form>'; f.submit()"
# How a page sends something. The first one is what a script does most.
SENDS = {
    "fetch": FETCH.format("/send", ""),
    "keepalive": FETCH.format("/send", "keepalive: true"),
    "XHR": "(() => { const x = new XMLHttpRequest(); x.open('POST', '/send'); x.send('b') })()",
    "beacon": "navigator.sendBeacon('/send', 'b')",
    "form": FORM.format("/send"),
    "passed on": FETCH.format("/onward", ""),
    "form passed on elsewhere": FORM.format("/away"),
}


class WayTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lab = Lab({"/": HEAD, "/quiet": HEAD})
        cls.addClassCleanup(cls.lab.close)

    def setUp(self):
        self.line = Line(0)
        self.addCleanup(self.line.server.close)
        self.home, self.lab.site = self.lab.site, f"http://localhost:{self.line.port}"
        self.other = self.lab.site.replace("localhost", "127.0.0.1")
        self.line.away = self.other
        self.addCleanup(setattr, self.lab, "site", self.home)
        self.holder = None
        self.addCleanup(self.free)

    def free(self):
        if self.holder:
            self.holder.line.close()
        self.lab.way.anew()

    def ready(self):
        """A page of the site, with connections that the browser keeps, there and at the other site."""
        for site in (self.other, self.lab.site):
            self.line.way, here, self.lab.site = "whole", self.lab.site, site
            self.lab.show("/quiet")
            self.lab.js("Promise.all([1, 2, 3, 4].map((n) => fetch('/keep' + n).then((r) => r.text()))).then(() => 1)")
            self.lab.site = here
        self.line.way = "after"
        self.line.got.clear()

    def copies(self, how, rule):
        self.ready()
        if rule:
            self.holder = self.holder or pilot_passage.Holder(self.lab.way.port)
            self.holder.say(pilot_passage.SEND)
        self.lab.js(f"{how}; 1")
        end = time.monotonic() + 3
        while "/send" not in self.line.got and time.monotonic() < end:
            time.sleep(0.02)
        # Chromium does it at once.
        time.sleep(0.3)
        if rule:
            self.holder.say(pilot_passage.KNOWN)
            time.sleep(0.2)
        return self.line.got.count("/send")

    def test_what_breaks_before_the_answer_is_not_sent_again(self):
        """Without the rule each of these reaches the site more than once."""
        for name, how in SENDS.items():
            with self.subTest(name):
                self.assertGreater(self.copies(how, rule=False), 1)
                self.assertEqual(self.copies(how, rule=True), 1)

    def test_a_page_that_never_rests_sends_it_once(self):
        """Also when it opens connections all the time, or ahead."""
        for load in ("fetch('/keep').catch(() => 0)",
                     "document.head.append(Object.assign(document.createElement('link'), { rel: 'preconnect', href: location.origin }))"):
            with self.subTest(load):
                self.assertEqual(self.copies(f"setInterval(() => {load}, 5); {SENDS['fetch']}", rule=True), 1)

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
