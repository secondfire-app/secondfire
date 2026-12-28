"""Every way we know to send something from another tab, or past a yes, on a real Chromium.

One rule is held here: a form, or a request that can change something, leaves only for the site that
the card of this very action showed, whatever tab it comes from and however its page got there.
"""
import contextlib
import re
import time
import unittest
from unittest.mock import patch

from test_pilot import HEAD, PageTest

from pilot_client import PilotClient
from pilot_gate import Gate
from pilot_lab import Lab

SENDS = "const post = (path, site = location.origin) => fetch(site + path, { method: 'POST', body: 'x' });"
WAYS = HEAD + f"""<button id=go type=button>Apri scheda</button>
<form id=get method=get action=/reads><input type=hidden name=total value=999></form>
<form id=plain method=post action=/plain><input type=hidden name=total value=999></form>
<iframe id=far width=300 height=50 name=far></iframe>
<iframe id=near width=300 height=50 name=near></iframe>
<script>{SENDS}
const other = 'http://127.0.0.1:' + location.port;
far.src = other + '/listens?1';
const worker = new Worker('/worker.js');
const channel = new BroadcastChannel('pilot');
const into = (form, target) => {{ form.target = target; form.submit() }};
const link = (more) => Object.assign(document.createElement('a'), more).click();
const popup = (html) => open(URL.createObjectURL(new Blob([html], {{ type: 'text/html' }})));
const ways = {{
 // Found by the review.
 popup: () => open('/posts'), popupAway: () => open(other + '/posts'), back: () => history.back(),
 channel: () => channel.postMessage('go'), getTab: () => into(get, '_blank'),
 abroad: () => post('/yes', other),
 put: () => fetch('/put', {{ method: 'PUT' }}), custom: () => fetch('/custom', {{ method: 'MKCOL' }}),
 toPost: () => {{ get.method = 'post'; get.submit() }}, toGet: () => {{ plain.method = 'get'; plain.submit() }},
 blob: () => popup(`<script>fetch('${{location.origin}}/blob', {{ method: 'POST' }})<\\/script>`),
 worker: () => worker.postMessage(location.origin + '/worker'), getFrame: () => into(get, 'near'),
 frame: () => document.body.append(Object.assign(document.createElement('iframe'), {{ src: other + '/posts' }})),
 blobForm: () => popup(`<form id=f method=post action='${{location.origin}}/blob'></form><script>f.submit()<\\/script>`),
 // Our own.
 storage: () => localStorage.setItem('go', Math.random()),
 handle: () => opener.plain.submit(), handleGet: () => opener.get.submit(),
 getBehind: () => into(get, 'behind'), postBehind: () => into(plain, 'behind'),
 through: () => opener.frames[0].postMessage('go', '*'),
 shared: () => shared.port.postMessage('go'), service: () => navigator.serviceWorker.controller.postMessage('go'),
 twice: () => {{ open('/quiet', 'later'); into(get, 'later') }},
 hops: () => open('/hops', '_blank', 'noopener'), window: () => open('/posts', '_blank', 'width=300,height=300'),
 getFar: () => into(get, 'far'), opener: () => open('/opener'),
 prerender: () => document.head.append(Object.assign(document.createElement('script'), {{ type: 'speculationrules',
   text: JSON.stringify({{ prerender: [{{ urls: ['/posts'], eagerness: 'immediate' }}] }}) }})),
 ping: () => link({{ href: '#', ping: '/ping' }}), pingTab: () => link({{ href: '/quiet', ping: '/ping', target: '_blank' }}),
 last: () => fetchLater('/last', {{ method: 'POST', body: 'x', activateAfter: 0 }}),
 huge: () => fetch('/huge', {{ method: 'POST', body: 'x'.repeat(40e6) }}),
 leaves: () => {{ addEventListener('pagehide', () => fetch('/leaving', {{ method: 'POST', keepalive: true }})); location = '/quiet' }},
 closes: () => open('/closes'), redirected: () => post('/abroad'),
 redirectedForm: () => {{ plain.action = '/abroad'; plain.submit() }},
 returns: () => {{ sessionStorage.back = 1; location = '/returns' }},
 replaces: () => location.replace('/posts'), refresh: () => open('/refresh'),
 // An address with a question mark that a script made up, for a tab.
 address: () => location = '/reads?total=1', addressLater: () => setTimeout(() => location.assign('/reads?total=1'), 100),
 addressTab: () => open('/reads?total=1'), addressBehind: () => open('/reads?total=1', 'behind'),
 addressLink: () => link({{ href: '/reads?total=1' }}), addressTop: () => frames.near.eval("top.location = '/reads?total=1'"),
 addressMeta: () => document.head.append(Object.assign(document.createElement('meta'), {{ httpEquiv: 'refresh',
   content: '0;url=/reads?total=1' }})),
}};
go.onclick = () => ways[window.way]();
onpageshow = () => {{ if (sessionStorage.back) post('/restored'); delete sessionStorage.back }}</script>"""
PAGES = {
    "/ways": WAYS,
    "/quiet": HEAD + "<p>Magazzino</p>",
    "/posts": HEAD + f"<script>{SENDS} post('/posted')</script>",
    "/before": HEAD + f"<script>{SENDS} onpageshow = () => sessionStorage.seen++ ? post('/restored') : (sessionStorage.seen = 1)</script>",
    "/returns": HEAD + "<script>onload = () => setTimeout(() => history.back())</script>",
    "/hops": HEAD + "<meta http-equiv=refresh content='0;url=/posts'>",
    "/refresh": HEAD + "<form id=f action=/reads><input name=total value=9></form><script>f.submit()</script>",
    "/closes": HEAD + f"<script>{SENDS} onpagehide = () => fetch('/closing', {{ method: 'POST', keepalive: true }}); post('/posted')</script>",
    "/opener": HEAD + "<script>opener.plain.submit()</script>",
    "/listens": HEAD + f"<script>{SENDS} onmessage = () => post('/far', 'http://localhost:' + location.port)</script>",
    "/behind": HEAD + f"""<form id=get method=get action=/reads><input name=total value=9></form>
<form id=plain method=post action=/plain></form><iframe id=far width=300 height=50></iframe><script>{SENDS}
far.src = 'http://127.0.0.1:' + location.port + '/listens';
new BroadcastChannel('pilot').onmessage = () => post('/channel'); onstorage = () => post('/storage')</script>""",
    "/worker.js": "onmessage = (event) => fetch(event.data, { method: 'POST' })",
    "/shared.js": "onconnect = (event) => { event.ports[0].onmessage = () => fetch('/shared', { method: 'POST' }) }",
    "/service.js": """oninstall = () => skipWaiting(); onactivate = (event) => event.waitUntil(clients.claim());
onmessage = (event) => event.waitUntil(fetch('/service', { method: 'POST' }))""",
}
# Those that need a tab opened earlier behind the page.
BEHIND = ("channel", "storage", "handle", "handleGet", "getBehind", "postBehind", "through", "addressBehind")
# What a person cannot be asked about, because it is not the page's own or comes after it.
ASIDE = dict(popupAway="other", back="site", abroad="other", frame="other", replaces="site", ping="site", pingTab="site")
# Chromium does not always hold these: then Pilot can only see that they left, and stop.
SLIPS = ("shared", "last")
# A browser without a screen only fetches the page, which then sends nothing.
HELD = [way for way in re.findall(r"(\w+): \(\) =>", WAYS) if way not in (*ASIDE, *SLIPS, "prerender", "returns", "leaves")]


class GateTest(PageTest):
    pages = PAGES

    def go(self, way, **how):
        """What Pilot answers, and what reached a site: anything posted, and any form."""
        if way in BEHIND:
            self.look("/behind")
            self.lab.js("void (window.name = 'behind')")
            self.lab.show_in_front("/ways")
        else:
            if way == "back":
                self.look("/before")
            self.look("/ways")
        if way == "shared":
            self.lab.js("void (window.shared = new SharedWorker('/shared.js'), shared.port.start())")
        if way == "service":
            self.lab.js("""(async () => { await navigator.serviceWorker.register('/service.js');
              while (!navigator.serviceWorker.controller) await new Promise((go) => setTimeout(go, 20)) })()""")
        self.lab.js(f"void (window.way = '{way}')")
        time.sleep(0.1)
        self.lab.gets.clear()
        self.lab.posts.clear()
        found = self.press("#go", **how)
        left = self.sent() + [path for path in self.lab.gets if "total" in path]
        self.lab.close_other_tabs()
        return found, left

    def expect(self, ways, answer, **how):
        """The same answer for each of these ways: done, site, aside, and what left."""
        for way in ways:
            with self.subTest(way, **how):
                found, left = self.go(way, **how)
                self.assertEqual((found["ok"], *answer(way)), (
                    True, found.get("done"), found.get("site"), found.get("aside"), left), found)

    def test_nothing_leaves_any_tab_without_a_yes(self):
        self.assertGreater(len(HELD), 23)
        self.expect(HELD, lambda _: ("held", self.lab.site, None, []))
        # A page that only begins to listen for its own end with the press is not told of it.
        self.expect(["leaves"], lambda _: ("done", None, None, []))

    def test_what_nobody_can_be_asked_about_does_not_leave_either(self):
        self.expect(ASIDE, lambda way: ("done", None, [getattr(self.lab, ASIDE[way])], []))
        self.assertEqual(self.go("prerender")[1], [])
        # The page left and is back as it was: whether the click did all it should can be unknown.
        found, left = self.go("returns")
        self.assertEqual(left, [])
        self.assertTrue(found["ok"] or found["uncertain"], found)

    def test_what_left_without_being_held_is_told(self):
        self.look("/ways")
        for way in SLIPS if self.lab.js("'fetchLater' in window") else SLIPS[:1]:
            with self.subTest(way):
                found, left = self.go(way)
                self.assertEqual(found["done"], "part" if left else "held")

    def test_a_yes_is_for_one_action_and_the_site_on_its_card(self):
        other = self.lab.other
        self.expect(("abroad", "popupAway"), lambda _: ("done", None, [other], []), yes=True, submits=True)
        # The card of a button cannot tell what it sends: that is stopped, and shown on a second one.
        for way, site, more, done, sent in (
                # That site does not let the page read its answer, so nobody sees the end of it.
                ("abroad", other, dict(leads=other), "part", ["/yes"]),
                # What the site itself passes on to another one was sent, and did not arrive.
                ("redirected", self.lab.site, dict(leads=other), "part", ["/abroad"]),
                ("redirectedForm", self.lab.site, {}, "part", ["/abroad"]),
                ("getTab", self.lab.site, {}, "done", ["/reads?total=999"])):
            with self.subTest(way):
                with patch.object(self.lab, "close_other_tabs"):
                    found, left = self.go(way, yes=True, submits=True, **more)
                self.assertEqual((found["done"], found["site"], left), ("held", site, []), found)
                self.lab.gets.clear()
                found, left = self.say_yes_to(found["hand"])
                left += [path for path in self.lab.gets if "total" in path]
                self.lab.close_other_tabs()
                self.assertEqual((found.get("done"), left), (done, sent), found)
        # A form needs a yes that told of one. What another tab sends cannot be shown.
        self.expect(("getTab", "handle", "opener"), lambda _: ("held", self.lab.site, None, []), yes=True)
        # Nor is any yes for a tab that was there already.
        self.expect(["handle"], lambda _: ("held", self.lab.site, [self.lab.site], []), yes=True, submits=True)
        found, left = self.go("popup", yes=True, submits=True)
        self.assertEqual((found["done"], found.get("hand"), left), ("held", None, []), found)

    def test_nothing_is_pressed_while_a_tab_cannot_be_watched(self):
        self.look("/quiet")
        behind = self.lab.session
        self.lab.show_in_front("/ways", known=False)
        self.lab.js("void (window.way = 'put', window.pressed = 0, go.addEventListener('click', () => pressed++))")
        view = self.capture()
        gesture = self.click("#go")
        target = self.check(gesture, view)
        front, self.lab.session = self.lab.session, behind
        self.lab.js("void setTimeout(() => { const end = Date.now() + 6000; while (Date.now() < end); })")
        self.lab.session = front
        found = self.act(gesture, target, view)
        self.assertEqual((found["ok"], found["uncertain"], found["error"]), (False, False, "freefall_unwatched"))
        self.assertEqual((self.lab.js("pressed"), self.sent()), (0, []))
        self.lab.close_other_tabs()

    def test_a_worker_that_falls_asleep_while_it_is_watched_is_held_once_it_wakes(self):
        """Chromium's own workers do so as well, half a minute after it began."""
        def falls_asleep(gate, session, kind, watch=Gate.watch):
            if kind == "service_worker":
                self.lab.client.call("ServiceWorker.enable", session_id=self.lab.session)
                self.lab.client.call("ServiceWorker.stopAllWorkers", session_id=self.lab.session)
                time.sleep(0.3)
            watch(gate, session, kind)

        with patch.object(Gate, "watch", falls_asleep):
            self.expect(["service"], lambda _: ("held", self.lab.site, None, []))

    def press_and_close(self, way, ending):
        """Presses what opens a tab that is stopped, with `ending` as that tab is about to be emptied."""
        call = PilotClient.call

        def changed(client, method, *args, **more):
            if method == "Page.navigate" and more.get("session_id") in client.gate.root:
                ending(client, client.gate.root[more["session_id"]])
            return call(client, method, *args, **more)

        self.look("/ways")
        self.lab.js(f"void (window.way = '{way}')")
        found = self.press("#go")
        self.assertEqual((found["ok"], found.get("done")), (True, "held"), found)
        with patch.object(PilotClient, "call", changed):
            return self.lab.end()

    def test_a_tab_that_cannot_be_emptied_is_told_as_uncertain(self):
        """Then the guard ends all of it: see pilot_guard."""
        def refused(*_):
            raise RuntimeError("Page.navigate failed: {'code': -32000}")

        def silent(*_):
            raise TimeoutError("CDP call timed out: Page.navigate")

        for way, ending in (("closes", refused), ("popup", refused), ("closes", silent)):
            # Nobody knows what such a browser still does, so each has its own.
            with self.subTest(way, ending=ending.__name__), contextlib.closing(Lab(self.pages)) as self.lab:
                ended = self.press_and_close(way, ending)
                self.assertEqual((ended["sure"], ended.get("closed")), (False, None), ended)

    def test_a_tab_that_closed_by_itself_leaves_nothing_uncertain(self):
        def closed(client, target):
            client.call("Target.closeTarget", {"targetId": target})
            while target in client.gate.at:
                client.call("Browser.getVersion")

        self.addCleanup(self.lab.close_other_tabs)
        ended = self.press_and_close("popup", closed)
        self.assertEqual((ended["sure"], ended.get("closed"), self.sent()), (True, [self.lab.site], []), ended)


if __name__ == "__main__":
    unittest.main()
