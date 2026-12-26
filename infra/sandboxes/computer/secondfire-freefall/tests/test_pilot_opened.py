"""A link that only opened its page, on a real Chromium: what the page behind it wanted to send is stopped, and nobody
calls the link uncertain for that. For anything else that was stopped nobody knows what came of the press."""
import time
import unittest
from unittest.mock import patch

from test_pilot import HEAD, PageTest

import pilot_end

LINE = "const line = new WebSocket(location.origin.replace('http', 'ws') + '/line');"
SEND = "const send = (path) => fetch(path, { method: 'POST', body: 'x' }).catch(() => 0);"


def link(to, script="", more=""):
    return HEAD + f"<a id=go href='{to}' {more}>Ordini</a><script>{SEND}{script}</script>"


class OpenedTest(PageTest):
    pages = {
        "/live": HEAD + f"<h1>Ordini</h1><script>{LINE} line.onopen = () => setInterval(() => line.send('ping'), 200)</script>",
        "/reads": HEAD + f"<h1>Ordini</h1><button id=go type=button>Apri</button><script>{SEND}send('/read'); go.onclick = () => 0</script>",
        "/leaves": HEAD + f"<h1>Ordini</h1><script>{SEND}send('/read'); onpagehide = () => navigator.sendBeacon('/count', 'x')</script>",
        "/later": HEAD + f"<h1>Ordini</h1><script>{SEND}onmessage = () => send('/read'); const tell = () => window.postMessage(0)</script>",
        "/moves": HEAD + f"<h1>Ordini</h1><script>{SEND}send('/read').then(() => location = '/reads')</script>",
        "/half": HEAD + f"<h1>Ordini</h1><img src=/slow.png><script>{SEND}send('/read')</script>",
        "/calm": HEAD + "<h1>Ordini</h1>",
        "/toLive": link("/live"), "/toReads": link("/reads"), "/toLeaves": link("/leaves"), "/toMoves": link("/moves"), "/toHalf": link("/half"),
        "/toLater": link("/later"), "/liveTab": link("/live", more="target=_blank"), "/readsTab": link("/reads", more="target=_blank"),
        "/knownTab": link("/reads", more="target=_blank rel=opener"),
        "/saves": link("/reads", "go.onclick = () => navigator.sendBeacon('/save', 'x')"),
        "/savesCalm": link("/calm", "go.onclick = () => navigator.sendBeacon('/save', 'x')"),
        "/savesTab": link("/reads", "go.onclick = () => setTimeout(() => navigator.sendBeacon('/save', 'x'), 200)", "target=_blank"),
        "/savesBehind": link("/reads", "go.onclick = () => setTimeout(() => navigator.sendBeacon('/save', 'x'), 2000)", "target=_blank"),
        "/savesLater": link("/reads", "go.onclick = () => setTimeout(() => navigator.sendBeacon('/save', 'x'), 4000)", "target=_blank"),
        "/savesLeaving": link("/reads", "onpagehide = () => navigator.sendBeacon('/save', 'x')"),
        "/wrong": HEAD + f"<h1>Errore</h1><script>{SEND}send('/read')</script>", "/toWrong": link("/wrong"),
        "/mail": HEAD + "<form action=/reads><label>Testo <input name=text value='Ciao Paola'></label><button id=go>Invia</button></form>",
        "/elsewhere": link("/calm", "go.onclick = (event) => { event.preventDefault(); location = '/reads' }"),
        "/script": HEAD + "<button id=go type=button>Apri</button><script>go.onclick = () => { location = '/reads' }</script>",
    }

    def go(self, path):
        self.look(path)
        self.lab.posts.clear()
        self.lab.said.clear()
        found = self.press("#go")
        self.assertEqual((found["ok"], self.sent(), self.lab.said), (True, [], []), found)
        return found

    def ends(self):
        ended = self.lab.end()
        time.sleep(0.3)
        self.assertEqual((ended["sure"], self.sent(), self.lab.said), (True, [], []), ended)
        self.lab.close_other_tabs()
        return ended

    def test_a_link_opened_its_page_when_only_that_one_was_stopped(self):
        for path in ("/toLive", "/toReads", "/toLeaves", "/liveTab", "/readsTab"):
            with self.subTest(path):
                found = self.go(path)
                self.assertEqual((found.get("done"), found.get("kept"), found.get("opened")), ("done", True, True), found)
                time.sleep(0.5)
                # What it goes on trying is of that page as well, and so is what it says as it is closed.
                ended = self.ends()
                self.assertEqual((ended.get("closed"), ended.get("lateOpened")), ([self.lab.site], True if ended.get("late") else None), ended)

    def uncertain(self, *paths):
        for path in paths:
            with self.subTest(path):
                found = self.go(path)
                self.assertEqual((found.get("done"), found.get("kept"), found.get("opened")), ("done", True, None), found)
                self.assertIsNone(self.ends().get("lateOpened"))

    def test_what_the_page_of_the_link_sent_may_have_been_the_work(self):
        self.uncertain("/saves", "/savesCalm", "/savesLeaving")

    def test_the_page_behind_a_new_tab_has_time_for_what_the_press_made_it_send(self):
        """Chromium moves such a page once a second at most, and a slow computer later still: here it has longer."""
        with patch.object(pilot_end, "BEHIND_S", 5):
            self.uncertain("/savesTab", "/savesBehind")

    def test_what_the_page_behind_sends_much_later_is_told_as_uncertain_then(self):
        self.assertTrue(self.go("/savesLater").get("opened"))
        time.sleep(4)
        ended = self.ends()
        self.assertEqual((ended.get("late"), ended.get("lateOpened")), ([self.lab.site], None), ended)

    def test_a_script_that_goes_there_is_no_link(self):
        self.uncertain("/script", "/elsewhere")

    def test_after_a_form_the_page_it_brings_may_want_to_send_the_rest(self):
        self.look("/mail")
        found = self.press("#go", yes=True, submits=True)
        self.assertEqual((found.get("done"), found.get("halfway"), found.get("opened"), self.sent()), ("part", True, None, []), found)
        self.assertIsNone(self.ends().get("lateOpened"))

    def test_the_page_has_to_arrive_well_and_whole(self):
        """One came with an error, one never ended, and one went on to another."""
        self.lab.errors["/wrong"], self.lab.slow["/slow.png"] = 500, 9
        self.uncertain("/toWrong", "/toHalf", "/toMoves")

    def test_a_tab_that_the_page_of_the_link_can_reach_into_is_not_only_the_new_page(self):
        found = self.go("/knownTab")
        self.assertEqual((found.get("done"), found.get("opened")), ("held", None), found)
        self.ends()

    def test_what_comes_only_later_is_told_the_same_way(self):
        found = self.go("/toLater")
        self.assertEqual((found["done"], found.get("kept")), ("done", None), found)
        self.lab.join()
        self.lab.js("tell()")
        time.sleep(0.5)
        ended = self.ends()
        self.assertEqual((ended.get("late"), ended.get("lateOpened")), ([self.lab.site], True), ended)


if __name__ == "__main__":
    unittest.main()
