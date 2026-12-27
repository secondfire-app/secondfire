"""A tab without an address of its own can hold a whole page. When a job ends it is gone like any other, on a real
Chromium: nobody calls it closed because of what its address says."""
import json
import threading
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from test_pilot import HEAD, PageTest

import pilot_end
from pilot_client import EMPTY, PilotClient
from pilot_end import Ends

RETRY = "const retry = () => fetch(at + '/again', { method: 'POST', body: 'x' }).catch(() => setTimeout(retry, 200)); retry();"
TICKS = "setInterval(() => fetch(at + '/again', { method: 'POST', body: 'x' }).catch(() => 0), 200);"
LEAVES = "onpagehide = () => navigator.sendBeacon(at + '/again', 'x');" + RETRY
FORM = "const f = document.createElement('form'); f.method = 'post'; f.action = at + '/again'; document.documentElement.append(f); f.submit();"
PAGE = HEAD + """<button id=go type=button>Apri</button><script>
const page = (script) => `<script>const at = '${location.origin}'; ${script}<\\/script>`;
const into = (w, script) => { w.document.write(page(script)); w.document.close(); return w };
const frame = (more) => document.body.appendChild(Object.assign(document.createElement('iframe'), more));
const said = %s;
const ways = {
  retry: () => into(open('', '_blank'), said.retry), ticks: () => into(open('', '_blank'), said.ticks),
  leaves: () => into(open('', '_blank'), said.leaves), named: () => into(open('about:blank', 'one'), said.retry),
  window: () => into(open('', '_blank', 'width=300,height=300'), said.ticks),
  deep: () => into(open('', '_blank'), `const f = document.createElement('iframe'); document.documentElement.append(f); f.contentWindow.eval("const at = '" + at + "';" + ${JSON.stringify(said.retry)});`),
  waiting: () => into(open(there), said.ticks),
  asked: () => { const w = open(there); fetch('/came').then(() => into(w, said.ticks)) },
  beside: () => { open(there); fetch('/came').then(again) },
  moved: () => { into(open('', '_blank'), said.ticks); setTimeout(() => location = '/plain', 300) },
  blob: () => open(URL.createObjectURL(new Blob([page(said.retry)], { type: 'text/html' }))),
  empty: () => into(frame({}).contentWindow, said.retry), srcdoc: () => frame({ srcdoc: page(said.retry) }),
  after: () => { const w = into(open('', '_blank'), said.form); setInterval(() => w.closed && again(), 1500) },
  tells: () => { setInterval(() => between.postMessage(1), 100); fetch('/again', { method: 'POST', body: 'x' }) },
  nothing: () => document.title = 'Fatto',
};
const there = location.origin.replace('localhost', '127.0.0.1') + '/none';
const again = () => fetch('/again', { method: 'POST', body: 'x' }), between = new BroadcastChannel('one');
// Sends what the other page of its site could not, once that one is silent.
if (location.search.endsWith('listens')) { let last; between.onmessage = () => { clearTimeout(last); last = setTimeout(again, 1500) } }
const way = new URLSearchParams(location.search).get('way'), ready = 1;
go.onclick = () => ways[way]();</script>""" % json.dumps(dict(retry=RETRY, ticks=TICKS, leaves=LEAVES, form=FORM)).replace("</", "<\\/")
TABS, PARTS = ("retry", "ticks", "leaves", "named", "window", "deep", "waiting", "moved"), ("blob", "empty", "srcdoc")


A, B = "https://a.example", "https://b.example"


class KinTest(unittest.TestCase):
    def closed(self, **there):
        """Something of `a`, of site A, was stopped. Each other tab: its address, what opened it, whose page is in it."""
        there = {"a": (A + "/", None, A), **there}

        def call(method, _params=None, session_id=None, **_):
            if method == "Target.getTargets":
                return dict(targetInfos=[dict(targetId=one, url=url, **(dict(openerId=opener) if opener else {})) for one, (url, opener, _) in there.items()])
            return dict(frameTree=dict(frame=dict(id=session_id, securityOrigin=there[session_id][2])))

        gate = object.__new__(Ends)
        # Of an empty tab the browser says only what opened it, and that one may be of another site by now.
        said = {one: B if url == "about:blank" and opener in there else page for one, (url, opener, page) in there.items()}
        gate.__dict__.update(client=SimpleNamespace(call=call), at={one: one for one in there}, sites_of=said)
        return gate.kin({"a": {A}}, {A})

    def test_an_empty_tab_is_closed_unless_it_is_surely_of_a_page_that_stays(self):
        other, blank = (B + "/", None, B), "about:blank"
        for name, there, closed in (
                ("of the other site", dict(b=other, c=(blank, "b", B), d=(blank, "c", B)), {}),
                ("nobody knows whose", dict(b=other, c=(blank, "b", "://")), dict(c="null")),
                ("opened with no link", dict(b=other, c=(blank, None, "://")), dict(c="null")),
                ("its opener is gone", dict(b=other, c=(blank, "x", B)), dict(c=B)),
                ("it opened one in turn", dict(b=other, c=(blank, None, "://"), d=(B + "/", "c", B)), dict(c="null", d=B)),
                ("written before its opener went on", dict(b=other, c=(blank, "b", A)), dict(b=B, c=A)),
                ("written by the stopped one", dict(b=other, c=(blank, "a", A)), dict(c=A))):
            with self.subTest(name):
                self.assertEqual(self.closed(**there), {"a": A, **closed})


# Neither tries anything while the job is at work. Both do as their page goes.
BYE = HEAD + """<p>Conto</p><script>const shared = new SharedWorker('/shared.js');
const ready = new Promise((go) => shared.port.onmessage = () => go(1));
onpagehide = () => { shared.port.postMessage(0); navigator.sendBeacon('/again', 'x') }</script>"""
SHARED = """onconnect = ({ ports: [port] }) => { port.postMessage(1);
  const send = () => fetch('/again', { method: 'POST', body: 'x' }).catch(() => setTimeout(send, 50)); port.onmessage = send }"""


class ClosingTest(PageTest):
    pages = {"/": PAGE, "/plain": HEAD, "/bye": BYE, "/shared.js": SHARED}

    def setUp(self):
        self.addCleanup(self.lab.close_other_tabs)
        # The other site answers only when a test says so. A page of this one can wait until it was asked.
        self.answers, came = threading.Event(), threading.Event()
        self.lab.waits.update({"/came": came, "/none": SimpleNamespace(wait=lambda most: came.set() or self.answers.wait(most))})
        self.addCleanup(self.answers.set)

    def tabs(self):
        return {one["targetId"]: one["url"] for one in self.lab.client.call("Target.getTargets", {"filter": [{"type": "page"}]})["targetInfos"]}

    def press(self):
        view, gesture = self.capture(), self.click("#go")
        return self.act(gesture, self.check(gesture, view), view)

    def ends(self, wait=0.8, sites=None):
        """The job ends. None of the tabs there were is left, and nothing of them tries anything."""
        before = self.tabs()
        ended = self.lab.end()
        self.assertEqual((ended["sure"], ended.get("closed")), (True, sites or [self.lab.site]), ended)
        left = self.tabs()
        time.sleep(wait)
        self.assertEqual(([before[one] for one in before.keys() & left.keys()], [left[one] for one in left.keys() - before.keys()], self.lab.posts),
                         ([], ["about:blank"], []), before)

    def closes_each(self, ways):
        for way in ways:
            with self.subTest(way):
                self.look(f"/?way={way}")
                self.lab.posts.clear()
                self.assertEqual(self.press().get("done"), "held")
                self.ends()
                self.lab.close_other_tabs()

    def test_a_tab_that_a_page_wrote_into_is_closed(self):
        self.closes_each(TABS[:4])

    def test_nor_does_one_stay_that_is_something_else_or_whose_page_went_on(self):
        self.closes_each(TABS[4:])

    def test_a_tab_goes_and_its_site_gets_nothing_whatever_its_own_address_does(self):
        """What the step can say of itself hangs on that. That the tab goes, and what reaches the site, does not."""
        for way, answers, done, asked in (("waiting", False, "held", 0), ("asked", False, "held", 1),
                                          ("beside", True, "held", 1), ("beside", False, "part", 1)):
            with self.subTest(way, answers=answers):
                self.setUp()
                self.look(f"/?way={way}")
                self.lab.posts.clear()
                self.lab.gets.clear()
                if answers:
                    self.answers.set()
                self.assertEqual(self.press().get("done"), done)
                [opened] = [one for one, url in self.tabs().items() if "/?way=" not in url]
                ended = self.lab.end()
                self.assertTrue(ended["sure"], ended)
                self.assertNotIn(opened, self.tabs())
                self.answers.set()
                time.sleep(0.8)
                self.assertEqual((self.lab.posts, self.lab.gets.count("/none")), ([], asked))
                self.lab.close_other_tabs()

    def test_a_page_with_no_address_of_its_own_is_closed(self):
        self.closes_each(PARTS)

    def beside(self, address, script=None, opened=None):
        """The job is in a new tab in front, which nothing links to the one there was, or which that one opened.
        `opened`: what the one there was opened before."""
        self.look("/?way=nothing")
        client, session = self.lab.client, self.lab.session
        [first] = self.tabs()
        client.call("Page.navigate", {"url": address}, session_id=session)
        time.sleep(0.5)
        if opened:
            client.call("Runtime.evaluate", {"expression": f"void ({opened})", "userGesture": True}, session_id=session)
        if script:
            client.call("Runtime.evaluate", {"expression": script, "userGesture": True}, session_id=session)
        else:
            client.call("Target.createTarget", {"url": self.lab.site + "/?way=tells"})
        self.lab.join()
        self.lab.shown("/?way=tells")
        return first

    def test_a_page_that_could_send_for_the_closed_one_is_closed_with_it(self):
        opens = f"window.w = open('{self.lab.site}/?way=tells'); setInterval(() => w.closed && again(), 1500)"
        for way in ("the page that wrote it", "one of the same site", "one of another site that opened it"):
            with self.subTest(way):
                sites = [self.lab.site]
                if way == "the page that wrote it":
                    self.look("/?way=after")
                elif way == "one of the same site":
                    self.beside(self.lab.site + "/?way=listens")
                else:
                    self.beside(self.lab.other + "/?way=nothing", opens)
                    sites = sorted([*sites, self.lab.other])
                self.lab.posts.clear()
                self.assertEqual(self.press().get("done"), "held")
                self.ends(3.5, sites)
                self.lab.close_other_tabs()

    def test_a_tab_of_another_site_that_has_nothing_to_do_with_it_goes_and_is_not_blamed(self):
        """The job is over, and so is its browser. Only the site that tried something is named."""
        for script in (None, "window.w = open('', '_blank')", "window.w = into(open('', '_blank'), '')"):
            with self.subTest(script):
                self.beside(self.lab.other + "/?way=nothing", opened=script)
                before = {one for one, url in self.tabs().items() if not url.startswith(self.lab.site)}
                self.assertEqual(len(before), 2 if script else 1)
                self.press()
                self.assertEqual(self.lab.end()["closed"], [self.lab.site])
                self.assertEqual(list(self.tabs().values()), ["about:blank"])
                self.assertFalse(self.tabs().keys() & before)
                self.lab.close_other_tabs()

    def test_what_a_page_tries_as_it_goes_is_stopped_too(self):
        """It was never in anybody's way before. The browser is let go only once none of it is there."""
        self.look("/?way=nothing")
        self.press()
        self.lab.goes("/bye")
        self.assertEqual(self.lab.js("ready"), 1)
        self.lab.posts.clear()
        ended = self.lab.end()
        self.assertEqual((ended["sure"], ended.get("late")), (True, [self.lab.site]), ended)
        self.assertEqual(list(self.tabs().values()), ["about:blank"])
        self.lab.close_other_tabs()
        time.sleep(1)
        self.assertEqual(self.lab.posts, [])

    def test_the_tab_that_stays_is_none_of_those_that_go(self):
        """Chromium does not always say in time that a tab that has only just come is empty."""
        self.look("/?way=tells")
        self.press()
        told, call = [], PilotClient.call

        def called(client, method, params=None, **more):
            told.append((method, params))
            return call(client, method, *([] if params is None else [params]), **more)

        with patch.object(PilotClient, "call", called):
            self.assertEqual(self.lab.end()["sure"], True)
        self.assertEqual([params["url"] for method, params in told if method in ("Target.createTarget", "Page.navigate")], ["about:blank", EMPTY])
        self.lab.close_other_tabs()

    def test_an_empty_page_need_not_say_that_it_goes(self):
        self.look("/?way=tells")
        self.press()
        gate, close = self.lab.hold.gate, pilot_end.close_tabs

        def closed(client, targets, within_s):
            # It came a moment before its tab closed.
            for target in targets:
                gate.hear("Runtime.bindingCalled", dict(name=gate.token, payload=json.dumps(["", "late"])), gate.at[target])
            return close(client, targets, within_s)

        with patch.object(pilot_end, "close_tabs", closed):
            self.assertEqual(self.lab.end()["sure"], True)
        self.lab.close_other_tabs()

    def test_a_browser_that_keeps_a_tab_is_not_let_go(self):
        self.look("/?way=nothing")
        self.press()
        with patch.object(pilot_end, "close_tabs", lambda _client, _targets, _within_s: set()):
            self.assertEqual(self.lab.end()["sure"], False)

    def test_written_tabs_that_were_there_before_the_job_are_closed(self):
        """One that the page wrote, one that this one wrote in turn. The first of them is in front."""
        self.look("/?way=nothing")
        for script in ("window.one = into(open('', '_blank'), said.ticks)", "one.two = into(one.open('', '_blank'), said.retry)"):
            self.lab.client.call("Runtime.evaluate", {"expression": f"void ({script})", "userGesture": True}, session_id=self.lab.session)
        first = next(one for one, url in self.tabs().items() if url != "about:blank")
        self.lab.client.call("Target.activateTarget", {"targetId": first})
        self.lab.join()
        self.press()
        self.lab.posts.clear()
        time.sleep(0.5)
        self.ends()


if __name__ == "__main__":
    unittest.main()
