"""Which window is in front, on a real X11 screen with the window manager of a bot's computer.

It needs Xvfb, fluxbox and python3-xlib, as the computer image has, and is skipped without them.
"""
import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from pilot_lab import Lab

#: What starts every screen of a bot's computer.
START = Path(__file__).parents[2] / "secondfire-desktop" / "start-display"
READY = all(map(shutil.which, ("Xvfb", "fluxbox"))) and importlib.util.find_spec("Xlib")
PAGE = "<!doctype html><title>Prova</title><button>Cerca</button>"
#: Another program: a window of its own, or one that belongs to the window in front.
WINDOW = """
import os, sys
from Xlib import X, Xatom, display
screen = display.Display()
root = screen.screen().root
window = root.create_window(40, 40, 300, 200, 0, screen.screen().root_depth, X.InputOutput)
window.set_wm_name("Altro")
pid = int(sys.argv[2]) if len(sys.argv) > 2 else os.getpid()
window.change_property(screen.intern_atom("_NET_WM_PID"), Xatom.CARDINAL, 32, [pid])
if sys.argv[1] != "0":
    window.set_wm_transient_for(screen.create_resource_object("window", int(sys.argv[1])))
window.map()
while True:
    screen.next_event()
"""


@unittest.skipUnless(READY, "needs Xvfb, fluxbox and python3-xlib")
class WindowTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        home = tempfile.TemporaryDirectory()
        cls.addClassCleanup(home.cleanup)
        shown, told = os.pipe()
        cls.start("sh", str(START), "-displayfd", str(told), pass_fds=[told])
        os.close(told)
        with os.fdopen(shown) as number:
            screen = mock.patch.dict(os.environ, DISPLAY=f":{number.readline().strip()}", HOME=home.name)
        screen.start()
        cls.addClassCleanup(screen.stop)
        cls.start("fluxbox")
        cls.lab = Lab({"/": PAGE}, headless=False)
        cls.addClassCleanup(cls.lab.close)
        cls.lab.show("/")
        # A browser that just started on a screen may still be busy: its first picture can wait longer.
        cls.lab.client.call("Page.captureScreenshot", session_id=cls.lab.session, timeout_s=60)

    @classmethod
    def start(cls, *command, **options):
        process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **options)
        cls.addClassCleanup(process.wait)
        cls.addClassCleanup(process.kill)
        return process

    def until(self, state):
        from input_guard import front_window
        from page_host import browser_process

        browser = browser_process(self.lab.port)
        end = time.monotonic() + 10
        while front_window(browser) is not state:
            self.assertLess(time.monotonic(), end, f"front_window is not {state}")
            time.sleep(0.05)

    def look(self, **asked):
        """The whole way in, as the supervisor asks for it."""
        import page_host
        import pilot_hold

        # Tests that hold a browser run beside this one, and all of them would meet in one folder.
        alone = mock.patch.object(pilot_hold, "folder", lambda: Path(os.environ["HOME"]))
        with alone, mock.patch.dict(os.environ, RAKAZO_CDP_PORT=str(self.lab.port)):
            return page_host.pilot_session(
                self.lab.browser, asked or dict(op="capture", edge=1280, sites=self.lab.sites))

    def assert_seen(self):
        found = self.look()
        self.assertTrue(found["ok"], found.get("error"))

    def test_a_screen_that_nobody_touches_for_long_stays_open_to_pilot(self):
        """Pilot does not touch the mouse either, and a screen saver on closes the screen to it."""
        from Xlib import display

        screen = display.Display()
        self.addCleanup(screen.close)
        self.assertEqual(screen.get_screen_saver().timeout, 0)

    def test_a_browser_that_came_up_with_no_window_in_front_is_brought_there(self):
        from Xlib import X, Xutil, display, error
        from Xlib.protocol import event

        self.until(True)
        screen = display.Display()
        self.addCleanup(screen.close)
        root = screen.screen().root
        front = lambda: root.get_full_property(screen.intern_atom("_NET_ACTIVE_WINDOW"), X.AnyPropertyType).value[0]
        # Put away, it is there and no window is in front.
        away = event.ClientMessage(window=screen.create_resource_object("window", front()),
                                   client_type=screen.intern_atom("WM_CHANGE_STATE"), data=(32, [Xutil.IconicState, 0, 0, 0, 0]))
        root.send_event(away, event_mask=X.SubstructureRedirectMask | X.SubstructureNotifyMask)
        screen.flush()
        self.until(False)
        self.assertEqual(front(), 0)
        # Anything but the first command of a job leaves the screen as it is.
        self.assertEqual(self.look()["error"], "freefall_window")
        url = f"{self.lab.site}/"
        opened = self.look(op="open", url=url, expiresAt=int(time.time() * 1000) + 60_000)
        self.assertTrue(opened["ok"], opened)
        self.until(True)
        # Another program that comes just as Pilot asks for its own window is not worked over.
        root.send_event(away, event_mask=X.SubstructureRedirectMask | X.SubstructureNotifyMask)
        screen.flush()
        self.until(False)
        comes, clients = [], lambda: root.get_full_property(screen.intern_atom("_NET_CLIENT_LIST"), X.AnyPropertyType).value
        ask = event.ClientMessage

        def late(**fields):
            if not comes:
                before = len(clients())
                comes.append(subprocess.Popen([sys.executable, "-c", WINDOW, "0"]))
                while len(clients()) == before:
                    time.sleep(0.01)
            return ask(**fields)

        self.lab.gets.clear()
        with mock.patch.object(event, "ClientMessage", late):
            refused = self.look(op="open", url=url, expiresAt=int(time.time() * 1000) + 60_000)
        for window in comes:
            window.kill()
            window.wait()
        self.assertEqual((len(comes), refused.get("error"), refused.get("uncertain"), self.lab.gets), (1, "freefall_window", False, []))
        opened = self.look(op="open", url=url, expiresAt=int(time.time() * 1000) + 60_000)
        self.assertTrue(opened["ok"], opened)
        self.until(True)
        # Nor over one that nobody can tell for sure.
        import input_guard

        class Gone(error.XError):
            def __init__(self):
                pass

        read = input_guard.read

        def unsure(connection, window, name):
            if name == "_NET_CLIENT_LIST":
                raise Gone
            return read(connection, window, name)

        self.lab.gets.clear()
        with mock.patch.object(input_guard, "read", unsure):
            refused = self.look(op="open", url=url, expiresAt=int(time.time() * 1000) + 60_000)
        self.assertEqual((refused["error"], refused["uncertain"], self.lab.gets), ("freefall_window", False, []))
        # Another program in front keeps its place.
        own = front()
        window = subprocess.Popen([sys.executable, "-c", WINDOW, "0"])
        self.addCleanup(window.wait)
        self.addCleanup(window.kill)
        self.until(False)
        for behind in (False, True):
            with self.subTest(behind=behind):
                if behind:
                    # It came before the page is opened, and may come up again over what somebody then sees.
                    comes = event.ClientMessage(window=screen.create_resource_object("window", own),
                                                client_type=screen.intern_atom("_NET_ACTIVE_WINDOW"), data=(32, [2, X.CurrentTime, 0, 0, 0]))
                    root.send_event(comes, event_mask=X.SubstructureRedirectMask | X.SubstructureNotifyMask)
                    screen.flush()
                    self.until(True)
                refused = self.look(op="open", url=url, expiresAt=int(time.time() * 1000) + 60_000)
                self.assertEqual((refused["error"], refused["uncertain"], self.lab.gets), ("freefall_window", False, []))
        # Only until the first page is there: a job that goes on asks for the window in front.
        self.assert_seen()

    def test_only_the_managed_browser_in_front_is_looked_at(self):
        from Xlib import X, display

        from input_guard import front_window

        self.until(True)
        self.assert_seen()
        # Another browser, even of the same program, is not the managed one.
        self.assertFalse(front_window(os.getpid()))
        screen = display.Display()
        self.addCleanup(screen.close)
        front = screen.screen().root.get_full_property(
            screen.intern_atom("_NET_ACTIVE_WINDOW"), X.AnyPropertyType).value[0]
        for title, what in (
            ("another program", ["0"]),
            ("a dialog of the browser itself", [str(front), str(self.lab.browser_pid)]),
        ):
            with self.subTest(title):
                window = subprocess.Popen([sys.executable, "-c", WINDOW, *what])
                try:
                    self.until(False)
                    refused = self.look()
                    self.assertEqual((refused["ok"], refused["error"]), (False, "freefall_window"))
                    self.assertNotIn("view", refused)
                finally:
                    window.kill()
                    window.wait()
                self.until(True)
                self.assert_seen()


if __name__ == "__main__":
    unittest.main()
