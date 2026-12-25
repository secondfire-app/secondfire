"""What a page sends as it goes away, when the one after it takes its time, on a real Chromium.

The site gets the request that brings the next page at once. The page before it stays until the
answer comes, and only then hears that it is going away: whoever stopped looking meanwhile would
say «done» while that page still sends something.
"""
import time
import unittest
from unittest.mock import patch

from test_pilot import HEAD, PageTest

import pilot_gate

LEAVES = "addEventListener('pagehide', () => { %s; fetch('/leaving', { method: 'POST', keepalive: true, body: 'x' }) });"
WAYS = HEAD + f"""<button id=go type=button>Apri scheda</button><a id=link href="/next?id=3">Magazzino</a>
<a id=tab href="/next?id=3" target=_blank>Ordini</a>
<form id=order method=post action=/order><input type=hidden name=total value=9></form>
<iframe id=near src=/inner width=300 height=50></iframe><iframe id=far width=300 height=50></iframe>
<script>{LEAVES % ""}
const other = 'http://127.0.0.1:' + location.port;
far.src = other + '/inner';
const ways = {{
 now: () => location = '/next', later: () => setTimeout(() => location = '/next', 10),
 away: () => setTimeout(() => location = other + '/next', 10),
 frame: () => near.contentWindow.location = '/next', farFrame: () => far.src = other + '/next',
 toFar: () => near.src = other + '/next', behind: () => opener.location = '/next',
 nothing: () => location = '/nothing', file: () => location = '/file', order: () => order.submit(),
 removed: () => {{ near.src = '/next'; setTimeout(() => near.remove(), 50) }},
 twice: () => {{ location = '/never'; setTimeout(() => location = '/next', 50) }},
}};
go.onclick = () => ways[window.way]();</script>"""
PAGES = {
    "/ways": WAYS,
    "/next": HEAD + "<p>Magazzino</p>",
    "/never": HEAD,
    "/first": HEAD + f"<script>{LEAVES % ''}</script>",
    "/inner": HEAD + f"<script>{LEAVES % ''}</script>",
    "/busy": WAYS.replace(LEAVES % "", LEAVES % "const end = Date.now() + 400; while (Date.now() < end);"),
}
LEAVE = ("now", "later", "away", "frame", "toFar", "behind", "twice")


class SlowTest(PageTest):
    pages = PAGES

    def setUp(self):
        super().setUp()
        self.lab.slow.clear()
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

    def test_a_page_that_takes_its_time_to_go_away_is_heard_as_well(self):
        for way in ("later", "away", "toFar"):
            with self.subTest(way):
                found, left = self.go(way, "/busy")
                self.assertEqual((found["ok"], found.get("done"), left), (True, "held", []), found)

    def test_a_page_that_never_comes_is_given_up_and_told_as_uncertain(self):
        self.lab.slow["/next"] = 2.5
        with patch.object(pilot_gate, "ARRIVE_S", 0.5):
            for way in ("later", "away", "frame", "toFar", "behind"):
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
        found, left = self.go("order", yes=True, submits=True, wait=0)
        self.assertEqual((found["ok"], found.get("done"), left.count("/order")), (True, "done", 1), found)
        self.assertEqual(self.lab.js("document.title"), "Sent")
        self.lab.slow["/order"] = 2.5
        with patch.object(pilot_gate, "ARRIVE_S", 0.5):
            found, left = self.go("order", yes=True, submits=True, wait=2.5)
        self.assertEqual((found["ok"], found.get("done"), left.count("/order")), (True, "part", 1), found)


if __name__ == "__main__":
    unittest.main()
