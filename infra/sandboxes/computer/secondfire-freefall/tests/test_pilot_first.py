"""The first page of a job opens in an empty browser that is held already: it reads what it likes, and sends nothing."""
import time
import unittest
from unittest.mock import patch

from pilot_lab import free_port
from test_pilot import HEAD, PageTest

import pilot_gate
import pilot_page
import pilot_send

ASKS = "fetch('/send', { method: 'POST', body: '{ orders { id } }' })"
SHOWS = "document.body.insertAdjacentHTML('beforeend', '<p>Ordine 12, consegnato<p><button id=again>Ordina di nuovo</button>')"
LOGIN = "<form method=post action=/login><input type=email aria-label=Email><input type=password><button>Entra</button></form>"
PAGES = {
    "/app": f"<!doctype html><title>Ordini</title><p id=wait>Un momento…</p><script>{ASKS}.then(() => {SHOWS}, () => 0)</script>",
    "/menu": HEAD + f"<nav><a id=help href=/data>Aiuto</a></nav><script>{ASKS}.then(() => {SHOWS})</script>",
    "/says": f"<!doctype html><title>Ordini</title><script>{ASKS}.catch(() => setTimeout(() => {SHOWS}, 1000))</script>",
    # What it knows of the person is too old: it renews that by itself, and asks them when it cannot.
    "/renews": HEAD + f"<h1>Conto</h1><script>fetch('/refresh', {{ method: 'POST' }}).then(() => {SHOWS},"
                      f" () => document.body.insertAdjacentHTML('beforeend', `{LOGIN}`))</script>",
    "/reads": f"<!doctype html><title>Ordini</title><script>fetch('/data').then((r) => r.text()).then(() => {SHOWS})</script>",
    "/data": "12",
    "/waits": HEAD + "<p>Ordine 12</p><img src=/late>",
    "/blank": "<!doctype html><title>Ordini</title>",
    "/counted": "<!doctype html><title>Ordini</title><script>navigator.sendBeacon('/visit', '1')</script>",
    # As the new tab page of Google Chrome does.
    "/sends": "<!doctype html><script>setInterval(() => fetch('/log', { method: 'POST' }).catch(() => 0), 2)</script>",
    "/leads": "<!doctype html><script>location.replace('/tries')</script>",
    "/tries": HEAD + "<p>Ordine 12, consegnato ieri al vicino</p><script>setInterval(() => fetch('/send', { method: 'POST' }).catch(() => 0), 100)</script>",
}


class FirstPageTest(PageTest):
    pages = PAGES

    def start(self, path, at=None, begins="about:blank", ready=lambda: None, **more):
        self.lab.end()
        self.lab.join()
        self.lab.client.call("Page.navigate", {"url": begins}, session_id=self.lab.session)
        while self.lab.browser.front_tab(self.lab.port)[1] != begins:
            time.sleep(0.02)
        ready()
        self.lab.posts.clear()
        found = self.lab.step("start", url=at or self.lab.site + path, expiresAt=int(time.time() * 1000) + 60_000, slow=True, **more)
        self.lab.join()
        return found

    def how(self, path):
        """What the computer says of the page, once it is sure that nothing reached the site."""
        found = self.start(path)
        self.assertEqual((found["ok"], found.get("done"), self.sent()), (True, "done", []), found)
        return {key for key in ("kept", "opened", "empty", "leaked", "slow") if key in found}

    def ahead(self, value=""):
        """Whether the browser opens connections ahead, in the profile it uses. `value`: what it is to be from now on."""
        with pilot_send.Settings(self.lab.client) as settings:
            if value:
                settings.ask(f"chrome.settingsPrivate.setPref('{pilot_send.AHEAD}', {value})")
            return settings.ask(f"chrome.settingsPrivate.getPref('{pilot_send.AHEAD}').then((one) => one.value)")

    def test_no_job_starts_in_a_browser_that_may_send_again_by_itself(self):
        """Whoever started it, and with whatever profile: it is asked, and nothing of the site is read before."""
        self.assertEqual(self.ahead("0"), 0)
        self.assertEqual(self.how("/reads"), set())
        self.lab.end()
        self.assertEqual(self.ahead(), 2)
        self.lab.gets.clear()
        ask = pilot_send.Settings.ask
        for wrong in (patch.object(pilot_send, "NO_QUIC", "--not-there"),
                      patch.object(pilot_send.Settings, "ask", lambda *args: 0 if "setPref" in args[1] else ask(*args))):
            with wrong:
                found = self.start("/reads")
            self.assertEqual((found.get("error"), found.get("uncertain"), self.lab.gets), ("freefall_repeats", False, []), found)

    def test_content_that_is_asked_for_with_a_send_does_not_come(self):
        self.assertEqual(self.how("/app"), {"kept", "opened", "empty"})
        self.closes()

    def test_a_page_with_nothing_on_it_is_called_empty_however_slow_the_look_at_it_is(self):
        close = pilot_page.PilotPage.close
        with patch.object(pilot_page.PilotPage, "close", lambda page: (close(page), time.sleep(pilot_page.EMPTY_S))):
            self.assertEqual(self.how("/app"), {"kept", "opened", "empty"})

    def test_a_page_that_still_has_something_to_use_is_not_called_empty(self):
        self.assertEqual(self.how("/menu"), {"kept", "opened"})
        # Nor one that finds another way a moment later.
        self.assertEqual(self.how("/says"), {"kept", "opened"})

    def test_a_sign_in_that_renews_itself_is_stopped_and_the_page_asks_again(self):
        self.assertEqual(self.how("/renews"), {"kept", "opened"})
        self.assertIn("Entra", self.lab.step("report")["page"]["text"])

    def test_a_page_that_only_reads_opens_whole(self):
        self.assertEqual(self.how("/reads"), set())
        self.assertIn("Ordine 12, consegnato", self.lab.step("report")["page"]["text"])
        self.assertEqual(self.lab.end(), dict(sure=True))

    def test_what_the_page_that_a_browser_begins_with_sends_is_not_of_the_job(self):
        self.lab.pages["/framed"] = f"<!doctype html><iframe src={self.lab.other}/sends></iframe>"
        for begins in ("/sends", "/framed"):
            with self.subTest(begins):
                found = self.start("/reads", begins=self.lab.site + begins)
                self.assertEqual((found.get("done"), {"kept", "leaked", "late"} & found.keys()), ("done", set()), found)
                self.assertEqual(self.lab.end(), dict(sure=True))

    def test_a_job_that_only_looks_does_not_wait_for_the_frames_of_the_new_tab_page(self):
        """The one of Chrome has an empty frame, which never says that it goes."""
        def framed():
            tree, end = {}, time.monotonic() + 10
            while not tree.get("childFrames"):
                self.assertLess(time.monotonic(), end)
                tree = self.lab.client.call("Page.getFrameTree", session_id=self.lab.session)["frameTree"]
                time.sleep(0.02)
            time.sleep(0.2)
        found = self.start("/reads", begins="chrome://new-tab-page/", ready=framed)
        self.assertEqual(found.get("done"), "done", found)
        self.assertEqual(self.lab.end(), dict(sure=True))

    def test_a_frame_that_comes_just_as_pilot_begins_to_watch_keeps_nobody_waiting(self):
        """It stands still before its first script, and answers nothing that takes a moment."""
        watched, came = pilot_gate.Gate.all_watched, []

        def comes(gate):
            watched(gate)
            if not came:
                came.append(len(gate.lines.worlds))
                self.lab.js("document.body.append(Object.assign(document.createElement('iframe'), { src: '/reads?frame' })) ?? 1")
                while len(gate.lines.worlds) == came[0]:
                    gate.client.call("Browser.getVersion")
                watched(gate)

        with patch.object(pilot_gate.Gate, "all_watched", comes):
            found = self.start("/reads", begins=self.lab.site + "/menu")
        self.assertEqual((len(came), found.get("done")), (1, "done"), found)
        self.assertEqual(self.lab.end(), dict(sure=True))

    def test_no_address_is_asked_for_while_that_page_is_still_there(self):
        self.lab.gets.clear()
        with patch.object(pilot_page, "BLANK_S", 0), patch.object(
                pilot_page.page_secrets, "main_frame", return_value={"url": "chrome://newtab/"}):
            found = self.start("/reads")
        self.assertEqual((found["ok"], found["uncertain"], found["error"]), (False, False, "freefall_unwatched"), found)
        self.assertNotIn("/reads", self.lab.gets)

    def test_a_page_that_is_empty_for_another_reason_is_only_opened(self):
        self.assertEqual(self.how("/blank"), set())
        self.assertEqual(self.how("/counted"), {"kept", "opened"})

    def test_all_that_is_stopped_before_the_first_gesture_is_of_the_page_that_opened(self):
        self.assertEqual(self.how("/leads"), {"kept", "opened"})
        time.sleep(0.3)
        ended = self.lab.end()
        self.assertEqual((ended["sure"], ended["late"], ended.get("lateOpened")), (True, [self.lab.site], True))

    def test_a_site_nobody_said_yes_to_is_not_read(self):
        self.assertEqual(self.how("/away"), set())
        found = self.lab.step("capture", edge=1280)
        self.assertEqual((found["error"], found["site"]), ("freefall_elsewhere", self.lab.other))

    def test_an_address_that_was_asked_for_is_never_called_not_opened(self):
        """The site heard of it, and only the answer is missing."""
        found = self.start("/drop")
        self.assertEqual((found["ok"], found.get("uncertain")), (False, True), found)
        # The same when whoever is at the screen comes in between.
        with patch.object(self.lab, "check_input", side_effect=[None, None, ValueError("Screen interrupted")]) as asked:
            found = self.start("/reads")
        self.assertEqual((asked.call_count, found["ok"], found.get("uncertain")), (3, False, True), found)

    def test_a_site_that_nobody_could_ask_opens_nothing(self):
        for at in ("http://localhost:9/", f"http://localhost:{free_port()}/"):
            found = self.start("", at=at)
            self.assertEqual((found["error"], found.get("uncertain")), ("freefall_no_page", None), at)

    def test_a_site_that_sent_the_browser_on_to_nobody_was_asked(self):
        found = self.start("/nobody")
        self.assertEqual((found["ok"], found.get("uncertain")), (False, True), found)

    def test_a_page_that_never_comes_to_rest_is_not_whole_and_nothing_of_it_was_stopped(self):
        self.lab.slow["/late"] = 3
        with patch.object(pilot_page, "LOADS_S", 1):
            self.assertEqual(self.how("/waits"), {"slow"})
            # Unless something was.
            self.assertEqual(self.how("/tries"), {"kept", "opened"})
        # Nor is one whole that was ready only as the time was over.
        with patch.object(pilot_page, "LOADS_S", 1), patch.object(pilot_page, "QUIET_S", 1.5):
            self.assertEqual(self.how("/reads"), {"slow"})

    def test_an_answer_that_came_after_the_time_makes_no_page_whole(self):
        frame = pilot_page.page_secrets.main_frame

        def late(client, session):
            found = frame(client, session)
            time.sleep(1.2 if found["url"].endswith("/reads") else 0)
            return found
        with patch.object(pilot_page, "LOADS_S", 1), patch.object(pilot_page, "QUIET_S", 0), patch.object(
                pilot_page.page_secrets, "main_frame", late):
            self.assertEqual(self.how("/reads"), {"slow"})

    def test_a_page_that_takes_over_as_the_last_one_is_read_has_to_come_to_rest_too(self):
        self.lab.slow["/late"] = 3
        for where, name in ((pilot_page, "front_site"), (pilot_gate.Gate, "between")):
            real = getattr(where, name)
            for then, slow in (("/waits", True), ("/data", name == "between")):
                moves = []

                def moved(*at, real=real, then=then, moves=moves):
                    if not moves:
                        gate = self.lab.hold.gate
                        moves.append(gate.client.call("Page.navigate", {"url": self.lab.site + then}, session_id=gate.at[gate.target]))
                    return real(*at)

                with self.subTest(name, then=then), patch.object(pilot_page, "LOADS_S", 2), patch.object(where, name, moved):
                    # The job before this one ends first.
                    moves.append(None)
                    found = self.start("/reads", ready=moves.clear)
                    self.assertEqual((found.get("done"), "slow" in found, len(moves)), ("done", slow, 1), found)

    def test_nothing_is_called_whole_once_another_tab_is_in_front_or_the_time_is_over(self):
        real = pilot_gate.Gate.between

        def tab():
            tabs.append(self.lab.client.call("Target.createTarget", {"url": self.lab.site + "/data"})["targetId"])
            while self.lab.browser.front_tab(self.lab.port)[0] != tabs[-1]:
                time.sleep(0.02)

        whole = pilot_page.whole
        for name, meanwhile, last in (("another tab", tab, False), ("the time", lambda: time.sleep(2.2), False),
                                      ("another tab as its page is read for the last time", tab, True)):
            tabs, calls, over = [], [None], []

            def between(gate, meanwhile=meanwhile, calls=calls, last=last, over=over):
                over.append(True)
                if not calls and not last:
                    calls.append(meanwhile())
                return real(gate)

            def read(*at, meanwhile=meanwhile, calls=calls, last=last, over=over):
                found = whole(*at)
                if last and over and not calls:
                    calls.append(meanwhile())
                return found

            with self.subTest(name), patch.object(pilot_page, "LOADS_S", 2), patch.object(
                    pilot_page, "whole", read), patch.object(pilot_gate.Gate, "between", between):
                # The job before this one ends first.
                found = self.start("/reads", ready=lambda calls=calls, over=over: (calls.clear(), over.clear()))
                self.assertEqual((found.get("done"), found.get("slow"), len(calls)), ("done", True, 1), found)
            for one in tabs:
                self.lab.client.call("Target.closeTarget", {"targetId": one})

    def test_the_rest_of_one_page_does_not_count_for_the_next(self):
        frame, times = pilot_page.page_secrets.main_frame, iter(range(1000))
        with patch.object(pilot_page, "LOADS_S", 1.5), patch.object(
                pilot_page.page_secrets, "main_frame", lambda *at: dict(frame(*at), loaderId=str(next(times)))):
            self.assertEqual(self.how("/reads"), {"slow"})


if __name__ == "__main__":
    unittest.main()
