"""The one way out, with a real Chromium: what it sends again by itself, and what would go around it."""
import contextlib
import json
import socket
import time
import unittest

import pilot_lab  # noqa: F401  It finds the modules of the computer.
from test_pilot import HEAD, PageTest
from test_pilot_send import Line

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
