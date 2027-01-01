"""A real Chromium and invented pages on this machine, for the tests and the measure. No network."""
import asyncio
import base64
import contextlib
import functools
import hashlib
import http.client
import http.server
import importlib.machinery
import importlib.util
import json
import os
import re
import select
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.request
from concurrent.futures import Future
from pathlib import Path

HERE = Path(__file__).resolve().parent
COMPUTER = HERE.parent.parent
BROWSER_START_S = 20
sys.path[:0] = [str(HERE.parent), str(COMPUTER)]

# The managed browser starts with these: no page is kept for the Back button, and none leaves a request behind.
# An invented site of this machine may also talk to another one, as two sites on the internet do.
LAUNCHER = (COMPUTER / "rakazo-browser").read_text()
BROWSER_FLAGS = re.search(r"--disable-features=\S+", LAUNCHER)[0].strip('"') + ",LocalNetworkAccessChecks"

import page_secrets  # noqa: E402
import pilot_client  # noqa: E402
import pilot_end  # noqa: E402
import pilot_gate  # noqa: E402
import pilot_hold  # noqa: E402
import pilot_page  # noqa: E402
import pilot_passage  # noqa: E402
import pilot_send  # noqa: E402


def load_browser():
    (path,) = COMPUTER.glob("*-page-browser")
    loader = importlib.machinery.SourceFileLoader("page_browser", str(path))
    module = importlib.util.module_from_spec(importlib.util.spec_from_loader("page_browser", loader))
    # A launch profile of its own: the module may read the system's while it loads.
    sys.modules["page_browser"] = module
    loader.exec_module(module)
    return module


class Handler(http.server.BaseHTTPRequestHandler):
    pages = {}
    posts = []
    gets = []
    cookies = []
    # What pages said on the connections they keep open, and the addresses they opened these with.
    said = []
    lines = []
    # How long the site takes to answer for a page, and what else it says along with one.
    slow = {}
    says = {}
    # The pages that come only once the test lets them, each with the event it waits for.
    waits = {}
    # The pages that come with an error.
    errors = {}

    def end_headers(self):
        for name, value in self.says.get(self.path.split("?")[0], {}).items():
            self.send_header(name, value)
        super().end_headers()

    def reply(self, body, status=200):
        data = body.encode()
        self.send_response(status)
        kind = "javascript" if self.path.endswith(".js") else "html"
        self.send_header("Content-Type", f"text/{kind}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def listen(self):
        """A WebSocket, for as long as the page keeps it open."""
        self.lines.append(self.path)
        key = self.headers["Sec-WebSocket-Key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        self.protocol_version = "HTTP/1.1"
        self.send_response(101)
        for name, value in (("Upgrade", "websocket"), ("Connection", "Upgrade"),
                            ("Sec-WebSocket-Accept", base64.b64encode(hashlib.sha1(key.encode()).digest()).decode())):
            self.send_header(name, value)
        self.end_headers()
        self.close_connection = True
        with contextlib.suppress(ValueError, OSError, struct.error):
            while True:
                kind, size = self.rfile.read(2)
                size &= 127
                if size == 126:
                    size, = struct.unpack("!H", self.rfile.read(2))
                mask = self.rfile.read(4)
                text = bytes(byte ^ mask[at % 4] for at, byte in enumerate(self.rfile.read(size)))
                if kind & 15 == 8 or text == b"hang up":
                    return self.said.append(text.decode()) if text == b"hang up" else None
                self.said.append(text.decode())

    def do_GET(self):
        path = self.path.split("?")[0]
        if self.headers.get("Upgrade", "").lower() == "websocket":
            return self.listen()
        self.gets.append(self.path)
        self.cookies.extend(self.headers.get_all("Cookie", []))
        time.sleep(self.slow.get(path, 0))
        if path in self.waits:
            self.waits[path].wait(30)
        if path == "/drop":
            # The line breaks before any answer.
            self.close_connection = True
            return self.connection.shutdown(socket.SHUT_RDWR)
        if path in ("/nothing", "/file"):
            # No page comes of either: the browser stays where it is.
            self.send_response(200 if path == "/file" else 204)
            self.send_header("Content-Disposition", "attachment; filename=prova.txt")
            self.send_header("Content-Length", "0")
            return self.end_headers()
        if path in ("/away", "/nobody"):
            # The same site sends the browser to another one, which may not be there.
            port = self.server.server_address[1] if path == "/away" else free_port()
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{port}/other")
            return self.end_headers()
        self.reply(self.pages.get(path, "Missing"), self.errors.get(path, 200) if path in self.pages else 404)

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        self.posts.append((self.path, body))
        time.sleep(self.slow.get(self.path, 0))
        if self.path in ("/moved", "/abroad"):
            port = self.server.server_address[1]
            self.send_response(307)
            self.send_header("Location", "/landed" if self.path == "/moved" else f"http://127.0.0.1:{port}/landed")
            return self.end_headers()
        if self.path == "/to/204":
            self.send_response(204)
            return self.end_headers()
        if self.path.startswith("/to/") and "/loads" in self.pages:
            # The page after a message, as most sites do it.
            self.send_response(303)
            self.send_header("Location", "/loads?way=" + self.path[4:])
            return self.end_headers()
        self.reply("<!doctype html><title>Sent</title><p>Received")

    do_DELETE = do_PUT = do_PATCH = do_POST

    def log_message(self, *_):
        pass


def free_port():
    with contextlib.closing(socket.create_server(("127.0.0.1", 0))) as sock:
        return sock.getsockname()[1]


def startup_timeout(end, cap):
    remaining = end - time.monotonic()
    if remaining <= 0:
        raise TimeoutError("Browser not ready")
    return min(remaining, cap)


def saying_why(watched):
    """A step says only that some tab could not be watched. When a test meets that, its log says what was missing.
    One that nearly came to that is told as well, with how busy this computer was."""
    @functools.wraps(watched)
    def told(gate):
        began = time.monotonic()
        try:
            return watched(gate)
        except pilot_client.Unwatched:
            lines, answers = gate.lines, gate.client._pending
            print("Not watched:", gate.unwatched, [(session[:4], method, answers.get(number)) for number, (session, method)
                  in gate.asked.items()], list(lines.arming.values()), [one["why"] for one in lines.standing.values()],
                  lines.unborn, file=sys.stderr)
            raise
        finally:
            took = time.monotonic() - began
            if took > pilot_end.WATCHED_S / 4:
                print(f"Watched after {took:.1f}s, load {os.getloadavg()[0]:.1f} on {os.cpu_count()}", file=sys.stderr)

    return told


pilot_gate.Gate.all_watched = saying_why(pilot_gate.Gate.all_watched)


class Way(pilot_passage.Passage):
    """The passage of the lab, in this process. The invented sites are on this machine, so it may go there too."""

    def __init__(self):
        super().__init__(socket.create_server(("127.0.0.1", 0), backlog=512), allows=lambda _address: True)
        self.port = self.listener.getsockname()[1]
        self.finished = Future()
        self.thread = threading.Thread(target=lambda: asyncio.run(self.until_closed()), daemon=True)
        self.thread.start()

    async def until_closed(self):
        with contextlib.closing(self.listener):
            serving = asyncio.create_task(self.run())
            try:
                await asyncio.wrap_future(self.finished)
            finally:
                serving.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await serving

    def close(self):
        self.finished.set_result(None)
        self.thread.join()

    def anew(self):
        """As on another computer: it stays shut for good once the one that held it is gone."""
        async def free():
            while self.holder and pilot_passage.ALL not in self.shut:
                await asyncio.sleep(0.005)
            self.holder, self.sends, self.shut = None, False, set()
        asyncio.run_coroutine_threadsafe(free(), self.loop).result(5)


class Held:
    """What holds the browser from the first page of a job to its end. On the computer that is a process of its
    own. Here a thread listens between two steps."""

    def __init__(self, browser, port):
        self.browser, self.port = browser, port
        self.hold, self.turns, self.ended, self.wrong = None, threading.RLock(), None, None

    def check_input(self, age):
        """Nobody else is at this screen."""

    def holds(self):
        """Between two steps, as pilot_hold does it."""
        while True:
            time.sleep(0.01)
            with self.turns:
                if not self.hold:
                    return
                try:
                    self.hold.turn(0)
                except Exception as error:
                    self.wrong = repr(error)
                    self.hold = None

    def end(self):
        """The job is over: what the computer says of it. Nothing when no gesture was made."""
        with self.turns:
            hold, self.hold = self.hold, None
            pilot_client.STOP.clear()
            assert not self.wrong, self.wrong
            if hold:
                self.ended = hold.end()
                hold.client.close()
                if hold.gate.passage:
                    hold.gate.passage.line.close()
                self.way.anew()
                # Who looks after the server can always tell why, and never reads a word of a page.
                assert self.ended["sure"] or self.ended["why"], self.ended
                assert set(self.ended.get("why", ())) <= set(pilot_end.DOUBTS), self.ended
                return self.ended

    def known(self):
        with self.turns:
            return set(self.hold.gate.secrets) if self.hold else set()

    def does(self, args):
        try:
            if args["op"] not in pilot_hold.GESTURES:
                return pilot_page.step(self.browser, self.port, args, self.check_input, known=self.known)
            with self.turns:
                if not self.hold:
                    client = pilot_client.PilotClient(page_secrets.discover_ws_url(self.port))
                    client.connect()
                    self.hold = pilot_hold.Hold(self.browser, self.port, client)
                    threading.Thread(target=self.holds, daemon=True).start()
                try:
                    return self.hold.step(args, self.check_input)
                finally:
                    if not self.hold.gate.holding:
                        self.end()
        except Exception as error:
            # What the computer answers for anything unexpected.
            return dict(ok=False, stopped=True, uncertain=bool(args.get("started")), why="".join(traceback.format_exception(error)[-4:]))


class Lab(Held):
    """One browser and one site. `step` is what the supervisor would run on the computer."""

    def __init__(self, pages, headless=True, flags=BROWSER_FLAGS):
        self.pages, self.posts, self.gets, self.cookies, self.slow, self.says, self.errors = dict(pages), [], [], [], {}, {}, {}
        self.said, self.lines, self.waits = [], [], {}
        handler = type("Site", (Handler,), dict(
            said=self.said, lines=self.lines, waits=self.waits,
            pages=self.pages, posts=self.posts, gets=self.gets, cookies=self.cookies, slow=self.slow,
            says=self.says, errors=self.errors))
        with contextlib.ExitStack() as lifetime:
            self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
            lifetime.callback(self.server.server_close)
            threading.Thread(target=self.server.serve_forever, daemon=True).start()
            lifetime.callback(self.server.shutdown)
            self.site = f"http://localhost:{self.server.server_address[1]}"
            # The same server under another name is another site, for Chromium too.
            self.other = self.site.replace("localhost", "127.0.0.1")
            self.sites = [self.site]
            end = time.monotonic() + BROWSER_START_S
            while time.monotonic() < end:
                if self.starts(headless, flags, end):
                    break
                time.sleep(min(0.05, max(0, end - time.monotonic())))
            else:
                raise RuntimeError("Browser not ready")
            lifetime.enter_context(self.browser_resources)
            super().__init__(load_browser(), self.port)
            self.interrupted = False
            self.touched = None
            self.resources = lifetime.pop_all()

    def starts(self, headless, flags, end):
        """Start one browser and keep it only after CDP confirms its profile."""
        with contextlib.ExitStack() as attempt:
            self.port, self.way = free_port(), Way()
            attempt.callback(self.way.close)
            self.profile = tempfile.mkdtemp(prefix="pilot-lab-")
            try:
                self.process = subprocess.Popen(
                    [sys.executable, "-B", str(Path(__file__).with_name("browser_guard.py")), self.profile,
                     os.environ["SECONDFIRE_PILOT_CHROMIUM"], f"--remote-debugging-port={self.port}",
                     # Nobody signed the certificate of an invented site.
                     *["--headless"] * headless, "--no-sandbox", "--no-first-run", "--ignore-certificate-errors",
                     "--window-size=1000,700", *pilot_send.ONLY_WAY, f"{pilot_send.PASSAGE}{self.way.port}", flags,
                     "--force-device-scale-factor=1", "--lang=it", "about:blank"],
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, start_new_session=True)
            except BaseException:
                shutil.rmtree(self.profile, ignore_errors=True)
                raise
            attempt.callback(self.end_browser)
            if not select.select([self.process.stdout], [], [], max(0, end - time.monotonic()))[0]:
                return False
            if not (pid := self.process.stdout.readline()):
                return False
            self.browser_pid = int(pid)
            address = f"http://127.0.0.1:{self.port}"
            while time.monotonic() < end and self.process.poll() is None:
                try:
                    with urllib.request.urlopen(f"{address}/json/list", timeout=startup_timeout(end, 1)) as tabs:
                        if json.load(tabs):
                            break
                except (OSError, ValueError, http.client.HTTPException):
                    pass
                time.sleep(min(0.05, max(0, end - time.monotonic())))
            else:
                return False
            try:
                with urllib.request.urlopen(f"{address}/json/version", timeout=startup_timeout(end, 5)) as version:
                    url = page_secrets.local_ws_url(self.port, json.load(version).get("webSocketDebuggerUrl"))
                client = page_secrets.CdpClient(url)
                attempt.callback(client.close)
                client.connect(timeout_s=startup_timeout(end, 10))
                info = client.call("SystemInfo.getInfo", timeout_s=startup_timeout(end, 10))
            except (OSError, RuntimeError, ValueError, http.client.HTTPException):
                # The port may have belonged to a browser that closed after answering the first probe.
                return False
            if self.profile not in info.get("commandLine", ()) or time.monotonic() >= end:
                return False
            self.client = client
            self.browser_resources = attempt.pop_all()
            return True

    def close(self):
        with self.resources:
            self.end()
            # A test may have ended it already.
            with contextlib.suppress(Exception):
                self.client.call("Browser.close")

    def end_browser(self):
        self.process.stdin.close()
        self.process.wait()
        self.process.stdout.close()

    def check_input(self, age):
        touched = self.touched is not None and (time.time() - self.touched) * 1000 <= age
        if self.interrupted or touched:
            raise ValueError("Screen interrupted")

    def show(self, path):
        """A page that was there before the job."""
        self.end()
        self.goes(path)

    def goes(self, path):
        self.join()
        self.client.call("Page.navigate", {"url": self.site + path}, session_id=self.session)
        self.shown(path)

    def join(self):
        target, _ = self.browser.front_tab(self.port)
        self.session = self.client.call("Target.attachToTarget", {"targetId": target, "flatten": True})["sessionId"]

    def shown(self, path):
        end = time.monotonic() + 10
        while time.monotonic() < end:
            # Between one page and the next there is nothing to ask.
            with contextlib.suppress(RuntimeError):
                if self.js("document.readyState") == "complete" and self.js("location.href") == self.site + path:
                    return
            time.sleep(0.02)
        raise AssertionError(f"{path} was never shown")

    def show_in_front(self, path, known=True):
        """In a tab of its own: the page shown before stays open behind it. They may know each other."""
        tabs = len(self.browser.page_tabs(self.port))
        self.client.call("Runtime.evaluate", {
            "expression": f"void open({json.dumps(self.site + path)}, '_blank', '{'' if known else 'noopener'}')", "userGesture": True}, session_id=self.session)
        end = time.monotonic() + 10
        while len(self.browser.page_tabs(self.port)) == tabs:
            assert time.monotonic() < end
            time.sleep(0.02)
        self.join()
        self.shown(path)

    def open_behind(self, address):
        """A tab that this page opens, and that stays behind it. They know each other."""
        target, tabs = self.browser.front_tab(self.port)[0], len(self.browser.page_tabs(self.port))
        self.client.call("Runtime.evaluate", {"expression": f"void open({json.dumps(address)})", "userGesture": True}, session_id=self.session)
        end = time.monotonic() + 10
        while len(self.browser.page_tabs(self.port)) == tabs:
            assert time.monotonic() < end
            time.sleep(0.02)
        time.sleep(0.5)
        self.client.call("Target.activateTarget", {"targetId": target})
        # On a busy computer the page is in front before it is drawn again, and a picture of it is not yet the same.
        self.js("new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(() => go(1))))")
        while self.browser.front_tab(self.port)[0] != target:
            assert time.monotonic() < end
            time.sleep(0.02)

    def close_other_tabs(self):
        """Back to one tab, whatever a page opened."""
        for tab in self.browser.page_tabs(self.port)[:-1]:
            self.client.call("Target.closeTarget", {"targetId": tab["id"]})
        time.sleep(0.1)

    def answer_dialog(self):
        self.client.call("Page.enable", session_id=self.session)
        with contextlib.suppress(RuntimeError):
            self.client.call("Page.handleJavaScriptDialog", {"accept": True}, session_id=self.session)
        time.sleep(0.4)

    def js(self, expression):
        """The page's own world: what its own scripts would see."""
        return page_secrets.page_value(self.client.call(
            "Runtime.evaluate", {"expression": expression, "returnByValue": True, "awaitPromise": True},
            session_id=self.session))

    def point(self, selector):
        return self.js("(() => { const r = document.querySelector(" + json.dumps(selector)
                       + ").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2].map(Math.round) })()")

    def step(self, op, **args):
        # What the server sends with every look: the sites a person said yes to.
        return self.does({**dict(op=op, sites=self.sites), **args})
