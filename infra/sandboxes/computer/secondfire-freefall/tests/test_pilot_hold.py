"""What holds the browser lives in a process of its own, with a guard beside it. However either of them ends, on a real
Chromium, nothing that was on hold leaves."""
import os
import signal
import stat
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from test_pilot import HEAD, PageTest

import pilot_hold
from pilot_hold import GONE

HERE = Path(__file__).resolve().parent
PAGE = HEAD + """<button id=go type=button>Invia</button><script>
const send = (path, more) => fetch(path, { method: 'POST', body: 'ciao', ...more });
const again = () => send('/again').catch(() => setTimeout(again, 200));
const ways = {
  one: () => send('/send').catch(again), kept: () => { send('/send', { keepalive: true }); again() },
  leaves: () => { addEventListener('pagehide', () => navigator.sendBeacon('/again', 'x')); again() },
  worker: async () => { send('/send'); (await navigator.serviceWorker.ready).active.postMessage(0) },
  tab: () => { const w = open('', '_blank'); w.document.write(`<script>const send = ${send}, at = '${location.origin}/again';
    const again = () => send(at).catch(() => setTimeout(again, 200)); again()<\\/script>`); w.document.close() },
  nothing: () => document.title = 'Fatto',
};
const way = new URLSearchParams(location.search).get('way');
const ready = way === 'worker' ? navigator.serviceWorker.register('/worker.js').then(() => navigator.serviceWorker.ready).then(() => 1) : 1;
go.onclick = () => ways[way]();</script>"""
WORKER = """const mail = () => fetch('/again', { method: 'POST', body: 'x' }).catch(() => new Promise((go) => setTimeout(go, 50)).then(mail));
onmessage = (event) => event.waitUntil(mail());"""


def running(place):
    """The two processes that hold this browser: the one that does the steps, and the guard beside it."""
    def said(*command):
        return subprocess.run(command, capture_output=True, text=True).stdout.split()

    # What other processes were started with is nobody's business here.
    return [int(one) for guard in said("pgrep", "-f", f"pilot_guard.py .*{place} ") for one in (*said("ps", "-o", "ppid=", "-p", guard), guard)]


class HoldTest(PageTest):
    pages = {"/": PAGE, "/worker.js": WORKER, "/two": HEAD}

    def setUp(self):
        super().setUp()
        place = tempfile.TemporaryDirectory(prefix="ph", dir="/tmp")
        self.addCleanup(place.cleanup)
        self.touched = Path(place.name) / "touched"
        # On the computers of the bots all of them find each other in one place, whatever folder this test has.
        self.job = self._testMethodName
        more = dict(RAKAZO_CDP_PORT=str(self.lab.port), PILOT_LAB_TOUCHED=str(self.touched), SECONDFIRE_PILOT_STUCK_S="3",
                    PYTHONPATH=os.pathsep.join((str(HERE), str(HERE.parent), str(HERE.parent.parent))), TMPDIR=place.name)
        for patched in (patch.dict(os.environ, more), patch.object(self.lab.browser, "__file__", str(HERE / "hold_here.py")),
                        patch.object(tempfile, "tempdir", place.name)):
            patched.start()
            self.addCleanup(patched.stop)
        self.place = pilot_hold.folder()
        # The last word of a job in another test.
        (self.place / "ended").unlink(missing_ok=True)
        self.addCleanup(self.ask, "end")

    def ask(self, op, stops=lambda stop: None, **args):
        return pilot_hold.ask(self.lab.browser, dict(op=op, job=self.job, **args), stops)

    def press(self, way, stops=lambda stop: None):
        # Its way out stays shut once a job ends in doubt. The next one would have another computer.
        self.lab.way.anew()
        self.look(f"/?way={way}")
        self.assertEqual(self.lab.js("ready"), 1)
        self.lab.posts.clear()
        view, gesture = self.capture(), self.click("#go")
        target = self.check(gesture, view)
        return self.ask("act", gesture=gesture, seal=target["seal"], revision=view["revision"], submits=False, sites=self.lab.sites,
                        expiresAt=int(time.time() * 1000) + 60_000, own=dict(wrote=[], shown=[]), stops=stops)

    def gone(self, seconds=30):
        """The page that was stopped is not there any more, and whatever would try again has the time to."""
        end = time.monotonic() + seconds
        while self.lab.browser.front_tab(self.lab.port)[1] != "about:blank":
            self.assertLess(time.monotonic(), end)
            time.sleep(0.05)
        time.sleep(1.5)
        self.assertEqual(([one["url"] for one in self.lab.browser.page_tabs(self.lab.port)], self.lab.posts), (["about:blank"], []))

    # --------------------------------------------------------------------------------- one process for the whole job
    def test_every_step_of_a_job_meets_the_same_process_and_its_last_word_stays(self):
        found = self.press("one")
        self.assertEqual((found.get("done"), "hand" in found), ("held", True), found)
        first = running(self.place)
        time.sleep(2)
        self.assertEqual(self.lab.posts, [])
        sent = self.ask("send", hand=found["hand"]["name"], sites=self.lab.sites, expiresAt=int(time.time() * 1000) + 60_000,
                        own=dict(wrote=[], shown=[]))
        self.assertEqual((sent.get("done"), sent.get("sent"), self.lab.posts), ("done", True, [("/send", "ciao")]), sent)
        self.assertEqual(running(self.place), first)
        for _ in range(2):
            self.assertEqual(self.ask("end")["ended"]["sure"], True)
        self.assertEqual(running(self.place), [])
        # It ended well, so the browser still gets out, for a person who takes it over.
        self.lab.show("/two")
        # A job that is over does not begin again by itself.
        self.assertEqual(self.press("nothing").get("error"), "freefall_stopped")
        self.job = "job-2"
        self.assertEqual(self.press("nothing").get("done"), "done")

    def test_it_tells_a_look_what_only_the_browser_may_have_and_nobody_else_can(self):
        """The site gives a value, and then another one. Both are known to the end."""
        self.assertEqual(pilot_hold.known(), set())
        self.lab.pages.update({"/gives": "x", "/turns": "x"})
        for path, value in (("/gives", "primo-biscotto-1234"), ("/turns", "secondo-biscotto-5678")):
            self.lab.says[path] = {"Set-Cookie": f"sid={value}; HttpOnly; Path=/"}
        self.assertEqual(self.press("nothing").get("done"), "done")
        self.assertEqual(self.lab.js("fetch('/gives').then(() => fetch('/turns')).then(() => 1)"), 1)
        values = {"primo-biscotto-1234", "secondo-biscotto-5678"}
        self.assertLessEqual(values, pilot_hold.known())
        self.assertLessEqual(values, set(self.ask("end")["known"]))
        # It is over: what it knew is gone, and a look that comes now tells nothing.
        self.assertRaises(RuntimeError, pilot_hold.known)

    def test_the_end_closes_what_was_stopped_and_says_so_twice_alike(self):
        self.assertEqual(self.press("one").get("done"), "held")
        ended = self.ask("end")["ended"]
        self.assertEqual((ended["sure"], ended["closed"], ended["unsent"]), (True, [self.lab.site], "refused"), ended)
        self.assertEqual(self.ask("end")["ended"], ended)
        self.gone()

    def test_a_job_that_pressed_nothing_ends_for_sure(self):
        self.look("/")
        self.assertEqual(self.ask("end")["ended"], dict(sure=True, none=True))

    # --------------------------------------------------------------------------------- however it ends
    def test_nobody_left_to_tell_is_not_the_same_as_nothing_pressed(self):
        self.assertEqual(self.press("nothing").get("done"), "done")
        holds, guard = running(self.place)
        os.kill(holds, signal.SIGSTOP)
        for one in (guard, holds):
            os.kill(one, signal.SIGKILL)
        end = time.monotonic() + 5
        while running(self.place) and time.monotonic() < end:
            time.sleep(0.05)
        self.assertEqual(self.ask("end")["ended"], GONE)
        self.assertEqual(self.press("nothing").get("error"), "freefall_stopped")

    def test_nothing_leaves_when_it_is_killed(self):
        for number, way in enumerate(("one", "kept", "leaves", "worker", "tab")):
            with self.subTest(way):
                self.job = f"killed-{number}"
                self.assertEqual(self.press(way).get("done"), "held")
                os.kill(running(self.place)[0], signal.SIGKILL)
                self.gone()
                self.assertEqual(self.ask("end")["ended"], GONE)
                # The browser still works. For this job it does no more.
                self.assertEqual(self.press("nothing").get("error"), "freefall_stopped")

    def test_nothing_leaves_when_it_says_nothing_any_more(self):
        self.assertEqual(self.press("one").get("done"), "held")
        os.kill(running(self.place)[0], signal.SIGSTOP)
        self.gone()
        self.assertEqual((running(self.place), self.ask("end")["ended"]), ([], GONE))

    def test_without_its_guard_it_closes_everything_and_presses_nothing_more(self):
        self.assertEqual(self.press("one").get("done"), "held")
        os.kill(running(self.place)[1], signal.SIGKILL)
        self.gone()
        self.assertEqual(self.press("nothing").get("error"), "freefall_stopped")
        self.assertEqual(self.lab.js("document.title"), "Prova")

    def test_whoever_is_left_puts_everything_away_when_the_browser_does_not_say_that_it_is(self):
        with patch.dict(os.environ, PILOT_LAB_LOST="1"):
            for alone in (False, True):
                with self.subTest(alone):
                    self.job = f"lost-{alone}"
                    self.assertEqual(self.press("one").get("done"), "held")
                    if alone:
                        os.kill(running(self.place)[1], signal.SIGKILL)
                    self.assertEqual(self.ask("end")["ended"], dict(sure=False, why=[]))
                    self.gone()

    def test_a_tab_that_does_not_close_is_never_called_closed(self):
        """All stays on hold until the guard has ended it."""
        with patch.dict(os.environ, PILOT_LAB_STAYS="1"):
            self.assertEqual(self.press("tab").get("done"), "held")
            self.assertEqual(self.ask("end")["ended"], dict(sure=False, why=["tab"]))
            self.gone()

    def test_nothing_is_pressed_when_no_guard_can_start(self):
        with patch.dict(os.environ, PILOT_LAB_ALONE="1"):
            found = self.press("nothing")
        self.assertEqual((found["ok"], found["uncertain"], found["error"], self.lab.js("document.title")),
                         (False, False, "freefall_stopped", "Prova"))

    def test_the_first_page_is_not_even_asked_for_when_no_guard_can_start(self):
        more = dict(url=f"{self.lab.site}/two", sites=self.lab.sites, own=dict(wrote=[], shown=[]))
        self.lab.gets.clear()
        with patch.dict(os.environ, PILOT_LAB_ALONE="1"):
            self.assertFalse(self.ask("start", expiresAt=int(time.time() * 1000) + 60_000, **more)["ok"])
        self.assertEqual(self.lab.gets, [])
        self.job = "job-2"
        found = self.ask("start", expiresAt=int(time.time() * 1000) + 60_000, **more)
        self.assertEqual(found.get("done"), "done", found)
        self.assertIn("/two", self.lab.gets)

    def test_a_person_at_the_screen_ends_it(self):
        self.assertEqual(self.press("one").get("done"), "held")
        self.touched.touch()
        self.gone(10)
        ended = self.ask("end")["ended"]
        self.assertEqual((ended["sure"], ended["closed"]), (True, [self.lab.site]), ended)

    def test_whoever_asked_for_a_step_and_went_away_stops_the_job(self):
        for number, wait in enumerate((0, 0.4)):
            with self.subTest(wait):
                self.job = f"stopped-{number}"
                found = self.press("one", stops=lambda stop, wait=wait: threading.Timer(wait, stop).start() if wait else stop())
                self.assertFalse(found["ok"], found)
                self.assertTrue(self.ask("end")["ended"]["sure"])
                time.sleep(1.5)
                self.assertEqual(self.lab.posts, [])


class FolderTest(unittest.TestCase):
    def test_a_folder_of_somebody_else_or_a_link_is_not_used(self):
        with tempfile.TemporaryDirectory() as root, patch.object(pilot_hold.tempfile, "gettempdir", lambda: root), \
                patch.object(pilot_hold.os.path, "isdir", lambda _path: False):
            place = pilot_hold.folder()
            self.assertEqual(stat.S_IMODE(place.stat().st_mode), 0o700)
            place.chmod(0o755)
            self.assertRaises(PermissionError, pilot_hold.folder)
            place.rmdir()
            (Path(root) / "elsewhere").mkdir(mode=0o700)
            place.symlink_to(Path(root) / "elsewhere")
            self.assertRaises(PermissionError, pilot_hold.folder)


if __name__ == "__main__":
    unittest.main()
