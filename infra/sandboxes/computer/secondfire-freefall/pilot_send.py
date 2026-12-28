"""How something leaves the browser once a person said yes: once, and a saved login unseen by the page.

A saved login never enters the page at all: the page gets random marks, and the real words take their
place in the one request that may carry them.
"""
import base64
import contextlib
import html
import json
import secrets
import time
from urllib.parse import quote, quote_plus, unquote_plus, urlsplit

import page_secrets
from pilot_client import Repeats
from pilot_draft import body, header
from pilot_passage import Holder

# What Pilot's browser starts with. All goes through the passage, one connection for one request at a time, and there is
# no other way out: not over UDP, not for WebRTC, not to this computer, and not to ask for a name.
ONLY_WAY = ("--disable-quic", "--disable-http2", "--webrtc-ip-handling-policy=disable_non_proxied_udp",
            "--proxy-bypass-list=<-loopback>", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1")
PASSAGE = "--proxy-server=socks5://127.0.0.1:"


class Hidden:
    """A tab that nobody sees: an empty one, or a page of Chromium's own, open for as long as it is asked something."""
    url, ready = "about:blank", "true"

    def __init__(self, client):
        self.client, self.target = client, None

    def __enter__(self):
        try:
            self.target = self.client.call("Target.createTarget", {
                "url": self.url, "background": True, "hidden": True})["targetId"]
            self.session = self.client.call(
                "Target.attachToTarget", {"targetId": self.target, "flatten": True})["sessionId"]
            end = time.monotonic() + 3
            while self.ask(self.ready) is not True:
                if time.monotonic() >= end:
                    raise Repeats()
                time.sleep(0.01)
        except (RuntimeError, TimeoutError) as error:
            self.__exit__()
            raise Repeats() from error
        except Repeats:
            self.__exit__()
            raise
        return self

    def __exit__(self, *_):
        if self.target:
            with contextlib.suppress(RuntimeError, TimeoutError):
                self.client.call("Target.closeTarget", {"targetId": self.target}, timeout_s=2)

    def ask(self, expression, within_s=3):
        return page_secrets.page_value(self.client.call(
            "Runtime.evaluate", {"expression": expression, "returnByValue": True, "awaitPromise": True},
            session_id=self.session, timeout_s=within_s))


def passage_of(client):
    """The port of the passage that the browser which is open was started with. Asked back from it, whoever started it."""
    line = f'{client.call("SystemInfo.getInfo")["commandLine"]} '
    ways = [one for one in line.split() if one.startswith(("--proxy-", "--no-proxy-", "--host-"))]
    ports = [one.removeprefix(PASSAGE) for one in ways if one.startswith(PASSAGE)]
    if not all(f" {one} " in line for one in ONLY_WAY) or len(ways) != 3 or len(ports) != 1 or not ports[0].isdigit():
        raise Repeats()
    return int(ports[0])


class Way(Holder):
    """What the browser that is open goes out by. Without it nothing with a yes leaves."""

    def __init__(self, client):
        port = passage_of(client)
        try:
            super().__init__(port)
        except OSError as error:
            raise Repeats() from error

    def say(self, word):
        try:
            super().say(word)
        except OSError as error:
            raise Repeats() from error


# ------------------------------------------------------------------------------------ a saved login
def forms(value):
    """The ways a server could write a value back."""
    data = value.encode()
    return {form for form in (
        value, quote(value, safe=""), quote_plus(value), html.escape(value), html.escape(value, quote=False),
        json.dumps(value)[1:-1], json.dumps(value, ensure_ascii=False)[1:-1],
        base64.b64encode(data).decode(), base64.urlsafe_b64encode(data).decode(), data.hex()) if form}


class Login:
    """Marks in the page, the real login only in the one request that signs in there."""

    def __init__(self, site, frame, session, values):
        self.site, self.frame, self.session, self.values = site, frame, session, values
        self.marks = dict(username=f"u{secrets.token_hex(12)}@example.com", password=f"Aa1!{secrets.token_hex(16)}")
        self.sent = self.answered = self.leaked = self.refused = False

    def marked(self, text):
        read = text + unquote_plus(text)
        return [name for name, mark in self.marks.items() if mark in read or mark.partition("@")[0] in read]

    def judge(self, params, session):
        """`send`: the request to put the login in. `differs`: a mark goes anywhere else. `other`: no mark."""
        request, data = params["request"], body(params)
        address = urlsplit(request["url"])
        text = (data or b"").decode("utf-8", "replace")
        in_body = self.marked(text)
        if self.marked(request["url"] + json.dumps(request["headers"])) or data is None:
            return "differs"
        if not in_body:
            return "other"
        if (self.sent or request["method"] != "POST" or f"{address.scheme}://{address.netloc}" != self.site
                or not self.site.startswith("https://") or session != self.session
                or params["frameId"] != self.frame or params.get("redirectedRequestId")
                or self.filled(params) is None):
            return "differs"
        self.sent, self.request = True, params["requestId"]
        return "send"

    def filled(self, params):
        """The body with the real login in it, or None when it is not in a form that is surely understood."""
        kind = header(params, "content-type").split(";")[0].strip().lower()
        write = {"application/x-www-form-urlencoded": quote_plus,
                 "application/json": lambda value: json.dumps(value)[1:-1]}.get(kind)
        if not write:
            return None
        text = body(params).decode("utf-8", "replace")
        for name, mark in self.marks.items():
            if text.count(write(mark)) != 1:
                return None
            text = text.replace(write(mark), write(self.values[name]))
        return None if self.marked(text) else base64.b64encode(text.encode()).decode()

    def told(self, text):
        """Whether an answer of the site says the password back."""
        return any(form in text for form in forms(self.values["password"]))
