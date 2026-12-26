"""A tab without an address of its own can hold a whole page. When a job ends it is gone like any other, on a real
Chromium: nobody calls it closed because of what its address says."""
import json
import time
import unittest

from test_pilot import HEAD, PageTest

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
  waiting: () => into(open('http://localhost:9/none'), said.ticks),
  moved: () => { into(open('', '_blank'), said.ticks); setTimeout(() => location = '/plain', 300) },
  blob: () => open(URL.createObjectURL(new Blob([page(said.retry)], { type: 'text/html' }))),
  empty: () => into(frame({}).contentWindow, said.retry), srcdoc: () => frame({ srcdoc: page(said.retry) }),
  after: () => { const w = into(open('', '_blank'), said.form); setInterval(() => w.closed && again(), 1500) },
  tells: () => { setInterval(() => between.postMessage(1), 100); fetch('/again', { method: 'POST', body: 'x' }) },
  nothing: () => document.title = 'Fatto',
};
const again = () => fetch('/again', { method: 'POST', body: 'x' }), between = new BroadcastChannel('one');
// Sends what the other page of its site could not, once that one is silent.
if (location.search.endsWith('listens')) { let last; between.onmessage = () => { clearTimeout(last); last = setTimeout(again, 1500) } }
const way = new URLSearchParams(location.search).get('way'), ready = 1;
go.onclick = () => ways[way]();</script>""" % json.dumps(dict(retry=RETRY, ticks=TICKS, leaves=LEAVES, form=FORM)).replace("</", "<\\/")
TABS, PARTS = ("retry", "ticks", "leaves", "named", "window", "deep", "waiting", "moved"), ("blob", "empty", "srcdoc")


class ClosingTest(PageTest):
    pages = {"/": PAGE, "/plain": HEAD}

    def setUp(self):
        self.addCleanup(self.lab.close_other_tabs)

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

    def test_a_page_with_no_address_of_its_own_is_closed(self):
        self.closes_each(PARTS)

    def beside(self, address, script=None):
        """The job is in a new tab in front, which nothing links to the one there was, or which that one opened."""
        self.look("/?way=nothing")
        client, session = self.lab.client, self.lab.session
        [first] = self.tabs()
        client.call("Page.navigate", {"url": address}, session_id=session)
        time.sleep(0.5)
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

    def test_a_tab_of_another_site_that_has_nothing_to_do_with_it_stays(self):
        other = self.beside(self.lab.other + "/plain")
        self.press()
        self.assertEqual(self.lab.end()["closed"], [self.lab.site])
        self.assertEqual(list(self.tabs()), [other])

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
