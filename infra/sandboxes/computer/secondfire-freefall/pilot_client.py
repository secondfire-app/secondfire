"""The line to the browser, on which every word it says is heard by the gate, and what can end a step early."""
import contextlib
import json
import re
import select
import threading
import time
from urllib.parse import urlsplit

import page_secrets


class Leaving(Exception):
    """The page waits for a yes to go to the next one, and answers nothing before."""


class Changed(Exception):
    """The page is no longer what was read. Nothing reached it."""


class Dialog(Exception):
    """The page opened a question of its own. It is left for the person."""


class Unwatched(Exception):
    """Some tab of the browser could send something without being seen."""


def origin(address):
    parts = urlsplit(address)
    return f"{parts.scheme}://{parts.netloc.lower()}" if parts.scheme in ("http", "https") else "null"


def approved(site, sites):
    """Whether a person said yes to this site: that very one, its secure address, or its www name."""
    def names(one):
        parts = urlsplit(one)
        host = parts.netloc.removeprefix("www.")
        # The same address with a lock. A port of its own is another service.
        return {(parts.scheme, host), ("https", host)} if parts.port is None else {(parts.scheme, host)}

    parts = urlsplit(site)
    return (parts.scheme, parts.netloc.removeprefix("www.")) in set().union(*map(names, sites))


def family(site):
    """Sites with the same last two labels are taken as one owner's, only to choose what to say."""
    return (urlsplit(site).hostname or "").split(".")[-2:]


class Stopped(Exception):
    """A person pressed Stop while something was on its way."""


# Set when nobody waits for this step any more.
STOP = threading.Event()


# Sent here, a tab surely holds nothing any more. «about:blank» does not say so: a page can write into such a tab, and
# there it stays when the tab is sent to that address once more.
EMPTY = "data:,"


class Repeats(Exception):
    """Chromium could send the same request twice, so nothing was pressed."""


def in_time(end):
    """What is left until then, in seconds. Past it nothing may leave any more."""
    rest = end - time.monotonic()
    if rest <= 0:
        raise Repeats()
    return rest


def tabs(client):
    """What the browser says of every tab there is."""
    return {one["targetId"]: one for one in client.call("Target.getTargets", {"filter": [{"type": "page"}]})["targetInfos"]}


def own_process(client):
    """The managed browser's own process, as it says itself. Its command line reads differently
    from one build of Chromium to the next, and another program can have a similar one."""
    return next(one["id"] for one in client.call("SystemInfo.getProcessInfo")["processInfo"] if one["type"] == "browser")


def close_tabs(client, targets, within_s):
    """Those that are surely gone: the browser has them no more. What they held must have left them before."""
    if targets and not tabs(client).keys() - targets:
        # A browser ends with its last tab.
        client.call("Target.createTarget", {"url": "about:blank"})
    for target in targets:
        # One that is closed already is not found.
        with contextlib.suppress(RuntimeError):
            client.call("Target.closeTarget", {"targetId": target})
    end = time.monotonic() + within_s
    while (left := targets & tabs(client).keys()) and time.monotonic() < end:
        time.sleep(0.02)
    return targets - left


class Line:
    """The connection to the browser. The time that is left is asked for here, as a word is written and before each part of
    one is read: what comes before that takes time as well."""

    def __init__(self, sock, client):
        self.sock, self.client = sock, client

    def sendall(self, data):
        self.sock.settimeout(in_time(self.client.limit) if self.client.limit else 10)
        self.client.broken = True
        self.sock.sendall(data)
        self.client.broken = False

    def recv(self, size):
        if self.client.end:
            self.sock.settimeout(min(self.sock.gettimeout() or 10, in_time(self.client.end)))
        return self.sock.recv(size)

    def __getattr__(self, name):
        return getattr(self.sock, name)


class PilotClient(page_secrets.CdpClient):
    gate = None

    def __init__(self, url, beat=lambda: None):
        super().__init__(url)
        # `beat`: says that somebody is still here, each time that the browser is asked something.
        # `reads`: the tab whose page is asked something just now.
        self._then, self.beat, self.reads = {}, beat, None
        # `end`: past it nothing is written or read. `by`: the same for the next command alone, and not for its answer.
        # `limit`: which of them holds for what is written now.
        # `broken`: one was not written whole, so the browser may have understood anything, and hears nothing more.
        self.end = self.by = self.limit = None
        self.broken = False

    def connect(self, *args):
        super().connect(*args)
        self._sock = Line(self._sock, self)

    def call(self, *args, by=None, **more):
        self.beat()
        if STOP.is_set() and not (self.gate and self.gate.closing):
            raise Stopped()
        self.by = by
        return super().call(*args, **more)

    def _send(self, opcode, payload):
        self.limit, self.by = self.by or self.end, None
        if self.broken:
            raise RuntimeError("Nothing more can be said to the browser")
        super()._send(opcode, payload)

    def listen(self, seconds):
        """Hear what the browser says, without asking it anything. Waits for the first word at most this long."""
        self.beat()
        while self._buf or select.select([self._sock], [], [], seconds)[0]:
            self._sock.settimeout(10)
            message, seconds = json.loads(self._read_frame()), 0
            if not isinstance(message, dict):
                continue
            if message.get("id") in self._pending:
                self._pending[message["id"]] = message
            elif message.get("method"):
                self._handle_event(message)

    def post(self, method, params, session, then=None, by=None):
        """A command nobody waits the answer of, sent while another one is still running. `then` gets the answer."""
        self.by = by
        number = self._next_id
        self._next_id += 1
        if then:
            self._then[number] = then
        to = dict(sessionId=session) if session else {}
        self._send(1, json.dumps(dict(id=number, method=method, params=params, **to)).encode())
        return number

    def _read_frame(self):
        frame = super()._read_frame()
        answer = self._then and re.match(rb'\{"id":\s*(\d+)', frame)
        then = answer and self._then.pop(int(answer.group(1)), None)
        if not then:
            return frame
        then(json.loads(frame))
        return frame

    def _handle_event(self, message):
        if self.gate:
            self.gate.hear(message.get("method"), message.get("params") or {}, message.get("sessionId"))
            if self.reads and self.gate.leaves(self.reads):
                raise Leaving()
        if message.get("method") == "Page.javascriptDialogOpening" and (
                not self.gate or self.gate.active and not self.gate.closing and not self.gate.stopped):
            raise Dialog()
        super()._handle_event(message)

    def _skipped_event(self, head):
        super()._skipped_event(head)
        found = re.match(rb'\{"method":"Fetch\.requestPaused","params":\{"requestId":"([^"]+)"', head)
        if self.gate and found:
            self.gate.refuse_unread(found.group(1).decode())
