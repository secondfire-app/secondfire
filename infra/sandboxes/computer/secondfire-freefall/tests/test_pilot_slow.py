"""What a page sends as it goes away, when the one after it takes its time, on a real Chromium.

The site gets the request that brings the next page at once. The page before it stays until the
answer comes, and only then hears that it is going away: whoever stopped looking meanwhile would
say «done» while that page still sends something.
"""
import time
import unittest
from unittest.mock import patch

from pilot_lab import Lab
from test_pilot import HEAD, PageTest

import page_secrets
import pilot_end
import pilot_gate
import pilot_page

LEAVES = """addEventListener('pagehide', () => { %s; fetch('http://localhost:' + location.port + '/leaving',
 { method: 'POST', keepalive: true, mode: 'no-cors', body: 'x' }) });"""
# As long as the address says, for the page itself or for its frames.
BUSY = """const end = Date.now() + Number(new URLSearchParams(location.search).get(self === top ? 'top' : 'frame'));
 while (Date.now() < end);"""
WAYS = HEAD + f"""<button id=go type=button>Apri scheda</button><a id=link href="/next?id=3">Magazzino</a>
<a id=tab href="/next?id=3" target=_blank>Ordini</a>
<form id=order method=post action=/order><input type=hidden name=total value=9></form>
<iframe id=near src=/inner width=300 height=50></iframe><iframe id=far width=300 height=50></iframe>
<script>{LEAVES % ""}
const other = 'http://127.0.0.1:' + location.port;
far.src = other + '/inner';
const ways = {{
 now: () => location = '/next', later: () => setTimeout(() => location = '/next', 100),
 away: () => setTimeout(() => location = other + '/next', 100),
 frame: () => near.contentWindow.location = '/next', farFrame: () => far.src = other + '/next',
 toFar: () => near.src = other + '/next', behind: () => opener.location = '/next',
 fromFar: () => far.src = '/next', farToBlank: () => far.src = 'about:blank', farRemoveOnly: () => far.remove(),
 farRemoved: () => {{ far.src = '/next'; setTimeout(() => far.remove(), 50) }},
 nothing: () => location = '/nothing', file: () => location = '/file',
 order: () => setTimeout(() => order.submit(), 100),
 removed: () => {{ near.src = '/next'; setTimeout(() => near.remove(), 50) }},
 twice: () => {{ location = '/never'; setTimeout(() => location = '/next', 50) }},
}};
go.onclick = () => ways[window.way]();</script>"""
PAGES = {
    "/ways": WAYS,
    # Nothing of it speaks as it goes: a last word that comes late makes the outcome uncertain.
    "/form": WAYS.replace(LEAVES % "", "").replace("/inner", "/still"),
    "/still": HEAD,
    "/next": HEAD + "<p>Magazzino</p>",
    "/never": HEAD,
    "/first": HEAD + f"<script>{LEAVES % ''}</script>",
    "/inner": HEAD + f"<script>{LEAVES % ''}</script>",
    "/busy": WAYS.replace(LEAVES % "", LEAVES % BUSY).replace(" src=/inner", "").replace(
        "far.src = other + '/inner'",
        "near.src = '/busyInner' + location.search; far.src = other + '/busyInner' + location.search"),
    "/passes": HEAD + """<button id=go type=button>Apri scheda</button><iframe id=far></iframe><script>
far.src = 'http://127.0.0.1:' + location.port + '/passer';
go.onclick = () => { far.contentWindow.postMessage(0, '*'); setTimeout(() => far.remove(), 50) };</script>""",
    "/passer": HEAD + """<script>onmessage = () => fetch('http://localhost:' + location.port + '/abroad',
 { method: 'POST', keepalive: true, mode: 'no-cors', body: 'x' });</script>""",
    "/busyInner": HEAD + f"<script>{LEAVES % BUSY}</script>",
    # Nothing to send, and frames of every kind.
    "/calm": HEAD + """<button id=go type=button>Apri scheda</button><a id=link href="/next?id=3">Magazzino</a>
<a id=tab href="/next?id=3" target=_blank>Ordini</a><a id=out target=_blank>Altro sito</a>
<iframe src=/next></iframe><iframe id=far></iframe><iframe sandbox=allow-scripts src=/next></iframe>
<iframe sandbox=allow-scripts src=/closed></iframe>
<iframe sandbox=allow-scripts srcdoc="<meta http-equiv=Content-Security-Policy content='connect-src &quot;self&quot;'>"></iframe>
<iframe src="http://localhost:1/"></iframe><iframe src="data:text/html,Nota"></iframe>
<iframe srcdoc="<p>Nota"></iframe><iframe id=written></iframe><script>
const other = 'http://127.0.0.1:' + location.port;
far.src = other + '/next';
document.querySelector('#out').href = other + '/next';
written.contentDocument.write('<p>Scritto'); written.contentDocument.close();
const ways = { away: () => location = other + '/next', none: () => 0,
 frames: () => { for (const at of ['', other]) { const frame = document.createElement('iframe');
  frame.src = at + '/next'; document.body.append(frame); setTimeout(() => frame.remove(), 100) } } };
go.onclick = () => ways[window.way]();</script>""",
}
# The frame says it is gone at once, and only then sends. The timer is past the short quiet. A swapped
# frame may be gone before that send, so the wait can end first: the word is then the doubt, never done.
PAGES["/late-inner"] = HEAD + """<script>addEventListener('pagehide', () => { setTimeout(() => fetch(
 'http://localhost:' + location.port + '/leaving', { method: 'POST', keepalive: true, mode: 'no-cors', body: 'x' }), 800) })</script>"""
PAGES["/late-frame"] = WAYS.replace(" src=/inner", " src=/late-inner", 1).replace(
    "far.src = other + '/inner'", "far.src = other + '/late-inner'")
PAGES["/closed"] = PAGES["/next"]
PAGES["/strict"] = PAGES["/calm"].replace(HEAD, HEAD + """<meta http-equiv=Content-Security-Policy
 content="default-src 'none'; script-src 'unsafe-inline'; frame-src *">""")
# What only begins to listen, or only sends, when the page is already on its way out. `%s` is what the press adds.
SENDS = "fetch('http://localhost:' + location.port + '/leaving', { method: 'POST', keepalive: true, body: 'x', mode: 'no-cors' })"
LONG = "{ const end = Date.now() + 1200; while (Date.now() < end); }"
WORKER = f"""onmessage = (event) => {{ {LONG} const sent = {SENDS.replace("location.port", "PORT")}; event.waitUntil?.(sent) }};
onconnect = (event) => {{ event.ports[0].onmessage = onmessage }};"""
LAST = {
    "unload": ("", f"addEventListener('unload', () => {{ {LONG} {SENDS} }})"),
    "unloadLater": (f"addEventListener('pagehide', () => addEventListener('unload', () => {{ {LONG} {SENDS} }}))", ""),
    "pagehide": ("", f"addEventListener('pagehide', () => {{ {LONG} {SENDS} }}, true)"),
    "freeze": (f"document.addEventListener('freeze', () => {{ {LONG} {SENDS} }})", ""),
    "deferred": ("addEventListener('pagehide', () => window.fetchLater?.('/leaving', { method: 'POST', body: 'x' }))", ""),
    "worker": ("const worker = new Worker('/worker.js'); addEventListener('pagehide', () => worker.postMessage(0))", ""),
}
for name, (first, press) in LAST.items():
    PAGES[f"/last-{name}"] = HEAD + f"""<button id=go type=button>Apri scheda</button><script>{first}
go.onclick = () => {{ {press}; location = 'http://127.0.0.1:' + location.port + '/next' }};</script>"""
for name, press in (("goes", "location = '/next'"), ("stays", "0")):
    PAGES[f"/{name}"] = HEAD + f"<button id=go type=button onclick=\"{press}\">Apri scheda</button>"
STAYS = {
    "worker": "const worker = new Worker('/worker.js')",
    "shared": "const worker = new SharedWorker('/worker.js').port",
    "service": """let worker; navigator.serviceWorker.register('/worker.js');
navigator.serviceWorker.ready.then((ready) => { worker = ready.active })""",
}
for name, worker in STAYS.items():
    PAGES[f"/stays-{name}"] = HEAD + f"""<button id=go type=button>Apri scheda</button><script>{worker};
go.onclick = () => worker.postMessage(0);</script>"""
# In a tab behind, on another site: it goes on when the open one says so, and listens only from then on.
PAGES["/listens"] = HEAD + f"""<script>onmessage = () => {{
 addEventListener('pagehide', () => {{ {LONG} {SENDS} }}); location = 'http://localhost:' + location.port + '/next' }}</script>"""
PAGES["/calls"] = HEAD + """<button id=go type=button>Apri scheda</button><script>
go.onclick = () => opener.postMessage(0, '*')</script>"""
# A frame that no cookie and no request of its own can tell about.
PAGES["/boxed"] = HEAD + """<button id=go type=button>Apri scheda</button><iframe sandbox=allow-scripts src=/box></iframe>
<script>go.onclick = () => { location = 'http://127.0.0.1:' + location.port + '/next' }</script>"""
PAGES["/box"] = HEAD + f"<script>addEventListener('pagehide', () => {{ {LONG} {SENDS} }}, true)</script>"
# What a page may try, to look gone while it is still busy.
TRICKS = {
    "says": """dispatchEvent(new PageTransitionEvent('pagehide'));
 document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))""",
    "stops": "addEventListener('pagehide', (event) => event.stopImmediatePropagation())",
    "names": """document.body.insertAdjacentHTML('beforeend',
 '<form name=cookie></form><form name=visibilityState></form><form name=featurePolicy></form>')""",
    "late": f"addEventListener('visibilitychange', () => {{ {BUSY} }})",
}
# What was stopped is closed by Pilot: whatever it sends just then stays too. Chromium gives a frame of another
# site half a second for it.
SLOWLY = f"addEventListener('pagehide', () => {{ {LONG.replace('1200', '400')} {SENDS} }})"
PAGES["/slowly"] = HEAD + f"<script>fetch(location.search, {{ method: 'POST', body: 'x' }}); {SLOWLY}</script>"
for name, press in {"frame": "fetch('/first', { method: 'POST', body: 'x' })", "tab": "open('/slowly?tab')"}.items():
    PAGES[f"/closed-{name}"] = HEAD + f"""<button id=go type=button>Apri scheda</button><iframe id=far></iframe><script>
far.src = 'http://127.0.0.1:' + location.port + '/slowly'; go.onclick = () => {{ {press} }};</script>"""
PRESS = "go.onclick = () => ways[window.way]()"
for name, trick in TRICKS.items():
    PAGES[f"/{name}"] = PAGES["/ways" if name == "late" else "/busy"].replace(
        PRESS, f"{trick}; {PRESS}" if name == "stops" else f"go.onclick = () => {{ {trick}; ways[window.way]() }}")
LEAVE = ("now", "later", "away", "frame", "toFar", "farFrame", "fromFar", "farToBlank", "farRemoved", "farRemoveOnly",
         "behind", "twice")


class SlowTest(PageTest):
    pages = PAGES

    def setUp(self):
        super().setUp()
        self.lab.slow.clear()
        self.lab.says.update({f"/last-{name}": {"Permissions-Policy": "unload=*"} for name in ("unload", "unloadLater")})
        closed = {"Content-Security-Policy": "connect-src 'none'; report-uri /report"}
        self.lab.says.update({"/closed": closed, "/box": closed})
        self.lab.pages["/worker.js"] = WORKER.replace("PORT", self.lab.site.rpartition(":")[2])
        self.lab.slow.update({"/next": 0.8, "/nothing": 0.8, "/file": 0.8, "/order": 0.8, "/never": 8})

    def go(self, way, page="/ways", target="#go", wait=1, **how):
        if way == "behind":
            self.look("/first")
            self.lab.show_in_front(page)
        else:
            self.look(page)
        self.lab.js(f"void (window.way = '{way}')")
        self.lab.posts.clear()
        found = self.press(target, **how)
        # Long enough for the slow page to come after Pilot answered, and be heard.
        time.sleep(wait)
        left = self.sent()
        # Closing a tab makes its page leave as well.
        self.lab.close_other_tabs()
        return found, left

    def test_nothing_leaves_as_a_slow_page_takes_over(self):
        for way in LEAVE:
            with self.subTest(way):
                found, left = self.go(way)
                self.assertEqual((found["ok"], found.get("done"), left), (True, "held", []), found)
        # Taken away before the next page came, this frame says nothing in newer ones. Chrome 159 lets it speak.
        found, left = self.go("removed")
        self.assertEqual((found["ok"], found.get("done") in ("done", "held"), left), (True, True, []), found)
        found, left = self.go(None, target="#link")
        self.assertEqual((found["ok"], found.get("done"), left), (True, "held", []), found)

    def test_a_frame_that_sends_after_it_has_gone_is_not_called_done(self):
        """The frame says it is gone, and only then sends. 800 ms is past the short quiet and inside the
        leave wait. Without the wait the word is done. If the send is classified it is held, and if the
        wait ends first the word is the doubt. It is never done, and the laboratory does not receive it."""
        self.lab.slow["/next"] = 0
        found, left = self.go("toFar", "/late-frame", wait=2)
        self.assertEqual((found["ok"], found.get("done") in ("held", "part"), left), (True, True, []), found)

    def test_a_page_that_takes_its_time_to_go_away_is_heard_as_well(self):
        ways = {"top": ("later", "away"),
                "frame": ("toFar", "fromFar", "farToBlank", "farRemoved", "farRemoveOnly")}
        for slow in (0.8, 0):
            self.lab.slow["/next"] = slow
            for who, way in ((who, way) for who in ways for way in ways[who]):
                with self.subTest(way, slow=slow):
                    found, left = self.go(way, f"/busy?{who}=350")
                    # Taken away before its next page came, nobody knows whether this frame was done: that is a doubt.
                    doubt = way == "farRemoved" and found.get("done") == "part"
                    self.assertEqual((found["ok"], doubt or found.get("done") == "held", left), (True, True, []), found)

    def test_a_page_that_is_busy_for_long_while_it_goes_away_is_never_called_done(self):
        # The page around it is as busy, so what the frame sends in the end is still held. The other frame may
        # be cut off as the page is closed: that is a doubt.
        found, left = self.go("toFar", "/busy?frame=1500", wait=2.5)
        self.assertEqual((found["ok"], found.get("done") in ("held", "part"), left), (True, True, []), found)
        with patch.object(pilot_end, "LEAVES_S", 0.5):
            for way, who in (("away", "top"), ("fromFar", "frame"), ("farToBlank", "frame")):
                with self.subTest(way):
                    found, _ = self.go(way, f"/busy?{who}=1500")
                    self.assertEqual((found["ok"], found.get("done")), (True, "part"), found)

    def test_a_page_cannot_make_itself_look_gone(self):
        with patch.object(pilot_end, "LEAVES_S", 0.5):
            for name in TRICKS:
                with self.subTest(name):
                    found, _ = self.go("away", f"/{name}?top=1500")
                    # What listens after Pilot does not run at all.
                    end = "held" if name == "late" else "part"
                    self.assertEqual((found["ok"], found.get("done")), (True, end), found)

    def test_nothing_that_comes_last_of_all_leaves_unseen(self):
        self.lab.slow.clear()
        for name in LAST:
            with self.subTest(name):
                found, left = self.go(None, f"/last-{name}", wait=2.5)
                self.assertEqual((found["ok"], left), (True, []), found)
                self.assertNotEqual(found["done"], "part", found)
        with self.subTest("behind"):
            self.lab.show("/next")
            self.lab.js(f"void (location = '{self.lab.other}/listens')")
            time.sleep(0.6)
            self.lab.show_in_front("/calls")
            self.lab.posts.clear()
            found = self.press("#go")
            time.sleep(2.5)
            left = self.sent()
            self.lab.close_other_tabs()
            self.assertEqual((found["ok"], found.get("done"), left), (True, "done", []), found)
        with self.subTest("boxed"):
            found, left = self.go(None, "/boxed", wait=2)
            self.assertEqual((found["ok"], left), (True, []), found)
            self.assertNotEqual(found["done"], "done", found)

    def test_the_next_page_does_not_answer_for_the_one_before(self):
        """Asked how much of the click arrived, it is the first that has nothing to say. One that stayed is doubted."""
        ask = pilot_page.PilotPage.ask
        for page, done in (("/goes", "done"), ("/stays", "part")):
            def late(at, operation, page=page, **spec):
                if operation != "disarm":
                    return ask(at, operation, **spec)
                while page == "/goes" and page_secrets.main_frame(at.client, at.session)["loaderId"] == at.loader:
                    time.sleep(0.02)

            with self.subTest(page), patch.object(pilot_page.PilotPage, "ask", late):
                found, left = self.go(None, page)
                self.assertEqual((found["ok"], found.get("done"), left), (True, done, []), found)

    def test_a_page_that_was_stopped_is_waited_for_as_it_is_closed(self):
        for name in ("frame", "tab"):
            with self.subTest(name):
                found, left = self.go(None, f"/closed-{name}", wait=2)
                self.assertEqual((found["ok"], found.get("done"), left), (True, "held", []), found)
                self.closes()

    def test_a_worker_that_is_still_busy_is_waited_for(self):
        for name in STAYS:
            with self.subTest(name):
                self.look(f"/stays-{name}")
                time.sleep(0.5)
                self.lab.posts.clear()
                found = self.press("#go")
                time.sleep(2)
                # What a shared worker sends cannot always be held, but it is seen.
                end = ("held", []) if name != "shared" or found.get("done") == "held" else ("part", ["/leaving"])
                self.assertEqual((found["ok"], (found.get("done"), self.sent())), (True, end), found)
        # Chromium loads a service worker that was refused something anew before each page, and may never end.
        self.lab.show("/calm")
        self.lab.js("navigator.serviceWorker.getRegistrations().then((all) => Promise.all(all.map((w) => w.unregister())))")

    def test_a_browser_that_sends_for_a_page_later_is_not_used(self):
        lab = Lab(self.pages, flags="--disable-features=BackForwardCache")
        self.addCleanup(lab.close)
        lab.show("/calm")
        lab.js("void (window.way = 'none')")
        with patch.object(SlowTest, "lab", lab):
            found = self.press("#go")
        self.assertFalse(found["ok"], found)

    def test_a_calm_page_is_done_without_a_doubt(self):
        self.lab.slow.clear()
        self.lab.gets.clear()
        for page, way, target in (("/calm", None, "#link"), ("/calm", None, "#tab"), ("/calm", None, "#out"),
                                  ("/calm", "away", "#go"), ("/calm", "frames", "#go"), ("/calm", "none", "#go"),
                                  ("/strict", None, "#link"), ("/strict", "away", "#go")):
            with self.subTest(page, way=way or target):
                found, left = self.go(way, page, target, wait=0)
                self.assertEqual((found["ok"], found.get("done"), left), (True, "done", []), found)
        # What the pages told Pilot reached no site, neither as a request nor along with one.
        asked = {path.partition("?")[0] for path in self.lab.gets}
        self.assertEqual(asked - {"/calm", "/strict", "/next", "/closed", "/favicon.ico"}, set())
        self.assertEqual((self.lab.cookies, self.lab.client.call("Storage.getCookies")["cookies"]), ([], []))

    def test_what_a_frame_of_another_site_sends_does_not_leave_even_when_it_goes_away(self):
        found, left = self.go(None, "/passes", yes=True, submits=True)
        self.assertEqual((found.get("done"), found.get("hand"), left), ("held", None, []), found)

    def test_a_page_that_never_comes_is_given_up_and_told_as_uncertain(self):
        self.lab.slow["/next"] = 2.5
        with patch.object(pilot_gate, "ARRIVE_S", 0.5):
            for way in ("later", "away", "frame", "toFar", "farFrame", "behind"):
                with self.subTest(way):
                    found, left = self.go(way, wait=2.5)
                    self.assertEqual((found["ok"], found.get("done"), left), (True, "part", []), found)

    def test_an_answer_without_a_page_ends_the_wait(self):
        for way in ("nothing", "file"):
            with self.subTest(way):
                start = time.monotonic()
                found, left = self.go(way)
                self.assertEqual((found["ok"], found.get("done"), left), (True, "done", []), found)
                self.assertLess(time.monotonic() - start, pilot_gate.ARRIVE_S)

    def test_a_form_the_person_allowed_is_done_when_its_answer_is_there(self):
        found, _ = self.go("order", page="/form", yes=True, submits=True, wait=0)
        found, left = self.say_yes_to(found["hand"])
        self.assertEqual((found["ok"], found.get("done"), left.count("/order")), (True, "done", 1), found)
        self.assertEqual(self.lab.js("document.title"), "Sent")
        self.lab.slow["/order"] = 2.5
        found, _ = self.go("order", page="/form", yes=True, submits=True, wait=0)
        self.lab.posts.clear()
        with patch.object(pilot_gate, "ARRIVE_S", 0.5):
            found, _ = self.say_yes_to(found["hand"])
        time.sleep(2.5)
        left = self.sent()
        self.assertEqual((found["ok"], found.get("done"), left.count("/order")), (True, "part", 1), found)


if __name__ == "__main__":
    unittest.main()
