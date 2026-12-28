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
from pilot_client import tabs
from pilot_draft import body, header

# A hidden tab of Chromium's own. Only from there can its connections be closed.
SOCKETS = "chrome://net-internals/#sockets"
# Chromium does not say when it closed them. So a question goes the same way right after: its answer says so.
CLOSES = """new Promise((heard) => {
  const id = `pilot-${Math.random()}`, page = (self.cr ??= {}), was = page.webUIResponse;
  page.webUIResponse = (one, ...more) => one === id ? (page.webUIResponse = was, heard(true)) : was?.(one, ...more);
  chrome.send('flushSocketPools');
  chrome.send('hstsQuery', [id, 'localhost']);
})"""


# Its own setting «Preload pages», which opens connections ahead, and what turns QUIC off as it starts.
AHEAD, NO_QUIC = "net.network_prediction_options", "--disable-quic"


class Repeats(Exception):
    """Chromium could send the same request twice, so nothing was pressed."""


def in_time(end):
    """What is left until then, in seconds. Past it nothing may leave any more."""
    rest = end - time.monotonic()
    if rest <= 0:
        raise Repeats()
    return rest


class Hidden:
    """A page of Chromium's own, open for as long as it is asked something."""
    url, ready, hidden = None, "true", True

    def __init__(self, client):
        self.client, self.target = client, None

    def __enter__(self):
        try:
            self.target = self.client.call("Target.createTarget", {
                "url": self.url, "background": True, "hidden": self.hidden})["targetId"]
            self.session = self.client.call(
                "Target.attachToTarget", {"targetId": self.target, "flatten": True})["sessionId"]
            end = time.monotonic() + 3
            while self.ask(f"typeof chrome === 'object' && typeof chrome.send === 'function' && {self.ready}") is not True:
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


class FreshConnections(Hidden):
    """Chromium itself sends a request again when its connection breaks before the answer, whatever the request does.

    The site gets it twice or more, and nobody is told: not the page, and not who holds its requests. It does so on
    every connection that was there before: one it kept, one that was busy, one it opened ahead. On a new one it does not.
    """
    url = SOCKETS

    def close(self, within_s=3):
        """Every connection there is, also the busy ones, for what comes next. Back once that is done."""
        try:
            done = self.ask(CLOSES, within_s)
        except (RuntimeError, TimeoutError) as error:
            raise Repeats() from error
        if done is not True:
            raise Repeats()


class Settings(Hidden):
    """The settings of this very browser, in the profile it really uses. Chromium has no hidden tab for them."""
    url, ready, hidden = "chrome://settings/", "typeof chrome.settingsPrivate === 'object'", False

    def __exit__(self, *_):
        """Back once its tab is gone, and nothing takes that one for the page in front."""
        super().__exit__()
        end = time.monotonic() + 3
        while self.target in tabs(self.client):
            in_time(end)
            time.sleep(0.01)


def sure_of(client):
    """Before the first page: the browser that is open, however it was started, sends nothing on a connection opened
    ahead and nothing over QUIC. Asked back from it, since a policy or an earlier start may say otherwise."""
    with Settings(client) as settings:
        try:
            said = settings.ask(f"chrome.settingsPrivate.setPref({AHEAD!r}, 2)"
                                f".then(() => chrome.settingsPrivate.getPref({AHEAD!r})).then(({{ value }}) => value)")
        except (RuntimeError, TimeoutError) as error:
            raise Repeats() from error
    if said != 2 or NO_QUIC not in client.call("SystemInfo.getInfo")["commandLine"].split():
        raise Repeats()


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
