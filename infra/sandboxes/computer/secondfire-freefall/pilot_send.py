"""What really leaves the browser, against what a person read or allowed.

A draft is compared with the request itself, already stopped on its way out: a page can change what
it sends after the yes, and only the request tells. A saved login never enters the page at all: the
page gets random marks, and the real words take their place in the one request that may carry them.
"""
import base64
import contextlib
import hashlib
import html
import json
import re
import secrets
import time
import unicodedata
from urllib.parse import parse_qsl, quote, quote_plus, unquote, unquote_plus, urlsplit

import page_secrets

# Text that is worth a person's look even where a page hides it: an address, a number to call or to
# pay to, or words that make a sentence.
ADDRESS = re.compile(r"[^\s<>\"'(),;:@]+@[^\s<>\"'(),;:@]+\.[^\s<>\"'(),;:@]+")
NUMBER = re.compile(r"(?:\+|00)\d(?:[\s().-]?\d){7,14}|[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?")
SENTENCE = re.compile(r"[^\W\d_]{2,}(?:[\s,;:.!?'’-]+[^\W\d_]{1,}){2,}")
# What a text with markup points to: a person sees the words of a link, not where it goes.
POINTS = re.compile(r"""<[^>]*?\b(?:href|src|action|background|poster)\s*=\s*["']?([^"'\s>]+)""", re.I)
MAX_ADDS, MAX_ADDED = 5, 300
ON_DISK = b"\0on the disk\0"
# A hidden tab of Chromium's own. Only from there can the kept connections be closed.
SOCKETS = "chrome://net-internals/#sockets"


class Repeats(Exception):
    """Chromium could send the same request twice, so nothing was pressed."""


class FreshConnections:
    """Chromium itself sends a request again when a connection it kept open breaks before the answer.

    The site would get it twice. On a new connection it never does.
    """

    def __init__(self, client):
        self.client, self.target = client, None

    def __enter__(self):
        try:
            self.target = self.client.call("Target.createTarget", {
                "url": SOCKETS, "background": True, "hidden": True})["targetId"]
            self.session = self.client.call(
                "Target.attachToTarget", {"targetId": self.target, "flatten": True})["sessionId"]
            end = time.monotonic() + 3
            while self.ask("typeof chrome === 'object' && typeof chrome.send") != "function":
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

    def ask(self, expression):
        return page_secrets.page_value(self.client.call(
            "Runtime.evaluate", {"expression": expression, "returnByValue": True}, session_id=self.session,
            timeout_s=3))

    def close_kept(self):
        self.ask("chrome.send('closeIdleSockets')")


# ------------------------------------------------------------------------------------ reading a request
def body(params):
    """The bytes a request carries, or None when Chromium does not tell them."""
    request = params["request"]
    parts = request.get("postDataEntries")
    if parts is None:
        return None if request.get("hasPostData") else b""
    # A file on the disk is not read by the browser until it leaves.
    return b"".join(base64.b64decode(part["bytes"]) if "bytes" in part else ON_DISK for part in parts)


def header(params, name):
    return next((value for key, value in params["request"]["headers"].items() if key.lower() == name), "")


def carried(params):
    """Each value of a request with the name it goes by, or None when it cannot be read.

    A file is (name, its file name, its bytes). Anything else is (name, text, None).
    """
    address = urlsplit(params["request"]["url"])
    found = [(name, value, None) for name, value in parse_qsl(address.query, keep_blank_values=True)]
    data = body(params)
    if data is None:
        return None
    if not data:
        return found
    kind = header(params, "content-type")
    if kind.lower().startswith("multipart/form-data"):
        cut = re.search(r'boundary="?([^";]+)', kind)
        if not cut:
            return None
        for part in data.split(b"--" + cut[1].encode())[1:-1]:
            head, _, content = part.partition(b"\r\n\r\n")
            head = head.decode("utf-8", "replace")
            name = re.search(r'[; ]name="([^"]*)"', head)
            file = re.search(r'filename="([^"]*)"', head)
            content = content.removesuffix(b"\r\n")
            if not name:
                return None
            if file:
                found.append((name[1], unquote(file[1]), content))
                continue
            more = values(name[1], content)
            if more is None:
                return None
            found += more
        return found
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return None
    if kind.lower().startswith("application/x-www-form-urlencoded"):
        for name, value in parse_qsl(text, keep_blank_values=True, encoding="utf-8", errors="strict"):
            found += tree(name, value)
        return found
    more = values("", data)
    return None if more is None else found + more


def values(name, data):
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return None
    # Text with bytes no text has: a format of the site's own.
    if re.search(r"[\x00-\x08\x0e-\x1f]", text):
        return None
    return tree(name, text)


def tree(name, text):
    """A value, or all the values in it when it is JSON."""
    if text[:1] in ("{", "[", '"'):
        with contextlib.suppress(ValueError, RecursionError):
            found, rest = [], [(name, json.loads(text))]
            while rest:
                key, value = rest.pop()
                if isinstance(value, dict):
                    # A name can say something as well.
                    rest += [(str(inner), one) for inner, one in value.items()]
                    found += [("", str(inner), None) for inner in value if ADDRESS.search(str(inner))]
                elif isinstance(value, list):
                    rest += [(key, one) for one in value]
                elif isinstance(value, str) and value[:1] in ("{", "[") and value != text:
                    found += tree(key, value)
                elif value is not None and not isinstance(value, bool):
                    found.append((key, str(value), None))
            return found
    return [(name, text, None)]


def plain(text):
    """The words alone: how lines are cut and what a page wraps them in may change on the way."""
    if re.search(r"<[a-zA-Z/!]", text) or "&" in text:
        text = re.sub(r"<(?:style|script)\b.*?</(?:style|script)>|<!--.*?-->", "", text, flags=re.S | re.I)
        text = html.unescape(re.sub(r"</?[a-zA-Z][^>]*>", "", text))
    text = "".join(char for char in unicodedata.normalize("NFC", text) if unicodedata.category(char) != "Cf")
    return re.sub(r"\s+", "", text)


def same(shown, sent):
    """Whether they say the same. The name before an address is not another address."""
    if plain(shown) == plain(sent):
        return True
    people = {one.lower() for one in ADDRESS.findall(shown)}
    rest = re.sub(r"[\s,;<>]+", "", ADDRESS.sub("", shown))
    return bool(people) and not rest and {one.lower() for one in ADDRESS.findall(html.unescape(sent))} == people


# ------------------------------------------------------------------------------------ a draft a person read
class Draft:
    """The one request that sends what the card showed. Everything else that would change something stays."""

    def __init__(self, fields, hidden, adds):
        self.fields, self.adds = fields, []
        self.known = {plain(value) for value in (*hidden, *adds)}
        self.found = False

    def judge(self, params, form):
        """`send`: exactly the draft. `differs`: some of it, or more than it. `other`: nothing of it."""
        found = carried(params)
        if found is None:
            return "differs"
        texts = [(name, value) for name, value, file in found if file is None]
        files = [(value, file) for _, value, file in found if file is not None and (value or file)]
        written = [field for field in self.fields if field["kind"] == "text"]
        adds = self.unknown(found)
        there = [field for field in written if any(same(field["value"], value) for _, value in texts)
                 or self.listed(field["value"], texts)]
        # A form is the page's own way to send all of this. A script may say something of it, or nothing.
        shown = self.known | {plain(field["value"]) for field in self.fields}
        if not (form or there or files or adds or not written and any(
                value and plain(value) in shown for _, value in texts)):
            return "other"
        self.adds = adds
        # Nothing missing, nothing more, nothing under another name, and only once.
        if adds or self.found or len(there) < len(written) or not self.agrees(texts) or not self.attached(files):
            return "differs"
        self.found = True
        return "send"

    def listed(self, value, texts):
        """A list of addresses may travel one by one."""
        people = ADDRESS.findall(value)
        rest = re.sub(r"[\s,;<>]+", "", ADDRESS.sub("", value))
        return len(people) > 1 and not rest and all(any(same(one, text) for _, text in texts) for one in people)

    def attached(self, files):
        """The very files on the card. One still on the disk is known by its name only."""
        rest = [field for field in self.fields if field["kind"] == "file"]
        for name, content in files:
            known = next((field for field in rest if field["value"] == name and (
                content == ON_DISK or hashlib.sha256(content).hexdigest() == field["hash"])), None)
            if not known:
                return False
            rest.remove(known)
        return not rest

    def agrees(self, texts):
        """What goes by the name of a field is what that field shows."""
        return all(
            plain(value) in self.known if field["kind"] == "secret" else
            same(field["value"], value) or any(same(one, value) for one in ADDRESS.findall(field["value"]))
            for field in self.fields if field["kind"] != "file" and field.get("name")
            for name, value in texts if name == field["name"])

    def unknown(self, found):
        """What the request says to people that no field on the card showed."""
        shown = {plain(field["value"]) for field in self.fields} | self.known
        people = {one.lower() for value in (*(field["value"] for field in self.fields), *self.known)
                  for one in ADDRESS.findall(value)}
        adds = []
        for name, value, file in found:
            if file is not None:
                continue
            if name in ("query", "mutation") and re.match(r"\s*(?:query|mutation|subscription|fragment|\{)", value):
                continue
            points = [one for one in map(html.unescape, POINTS.findall(value)) if plain(one) not in shown]
            words = html.unescape(re.sub(r"<[^>]*>", " ", value))
            adds += [one[:MAX_ADDED] for one in points]
            if plain(value) in shown:
                continue
            others = [one for one in ADDRESS.findall(words) if one.lower() not in people]
            if others or NUMBER.search(words) or SENTENCE.search(words):
                adds.append(" ".join(words.split())[:MAX_ADDED])
        return list(dict.fromkeys(adds))[:MAX_ADDS + 1]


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
        self.sent = self.answered = self.leaked = False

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
