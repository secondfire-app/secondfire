"""The one request that sends what a person said yes to, read value by value as it leaves.

The rule is closed: a value may leave only if the card showed it, or if it was in the page when the
person said yes and the card told of it. Anything else stops the request, and a new card shows it whole.
What cannot be read for certain stops it as well. No list of suspicious shapes is looked for.
"""
import base64
import binascii
import datetime
import decimal
import hashlib
import html
import json
import re
import secrets
import time
import unicodedata
from urllib.parse import parse_qsl, unquote, urlsplit

# A code is shown as it is, however long the card can be. Anything else has to be read.
MAX_ADDS, MAX_ADDED, MAX_CODE = 20, 1000, 12_000
ADDRESS = re.compile(r"[^\s<>\"'(),;:@]+@[^\s<>\"'(),;:@]+\.[^\s<>\"'(),;:@]+")
# A plain name for a value, as programs write them. Any other name says something by itself.
NAME = re.compile(r"[A-Za-z_$][A-Za-z_$-]{0,40}\d{0,2}(?:\[(?:[A-Za-z_-]{0,40}|\d{1,3})\]){0,4}")
# What the browser writes in a request by itself. A script can write some of these too: see `spoken`.
OWN_HEADERS = ("accept", "accept-language", "content-type", "origin", "referer", "user-agent", "content-length",
               "cookie", "host", "connection", "accept-encoding", "cache-control", "pragma", "upgrade-insecure-requests",
               "priority")
MEDIA = r"(?:\*|application|text|image|multipart)/(?:\*|json|html|plain|xml|xhtml\+xml|javascript|webp|avif|apng|png|svg\+xml|event-stream|signed-exchange|form-data)"
ACCEPT = re.compile(rf"{MEDIA}(?:;(?:q=[01](?:\.\d)?|v=b3))*(?:, ?{MEDIA}(?:;(?:q=[01](?:\.\d)?|v=b3))*)*")
LANGUAGE = re.compile(r"[a-z]{2,3}(?:-[A-Z]{2})?(?:, ?[a-z]{2,3}(?:-[A-Z]{2})?)*(?:;q=0\.\d|, ?[a-z]{2,3}(?:-[A-Z]{2})?)*")
WORDS_TYPE = re.compile(r"(application/x-www-form-urlencoded|application/json|text/plain)(?:; ?charset=utf-8)?", re.I)
PARTS_TYPE = re.compile(r"multipart/form-data; ?boundary=([\w'()+,./:=?-]{1,70})")
PART = re.compile(r'Content-Disposition: form-data; name="([^"\r\n]*)"(; filename="([^"\r\n]*)")?(?:\r\nContent-Type: ([\w.+-]+/[\w.+-]+))?')
# Markup that only gives words a form. Anything else in a text is told as it is written.
TAG = re.compile(r"""<(/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z-]+(?:="[^"<>]*")?)*)\s*/?>""")
BLOCKS = {"p", "div", "br", "blockquote", "pre", "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "table", "tbody",
          "tr", "td", "th", "hr"}
FORMATS = BLOCKS | {"span", "b", "strong", "i", "em", "u", "s", "a", "font", "sub", "sup", "code"}
# How sites call the value that opens an account, also with a number, a place in a list or a version after it. The
# mark by which a site knows its own form again opens nothing, and is in most of them.
LOCKED = re.compile(r"^(?!.*(?:csrf|xsrf|authenticity|requestverification|captcha)).*?(?:authorization|tokens?|secrets?|passw(?:or)?d|passphrase|jwt|(?:api|access|auth|session|private|bearer|client|signing|webhook)[-_]?key"
                    r"|(?:^|[-_.])x[-_]auth|sess(?:ion)?[-_]?(?:id|cookie))(?:[-_.]?v?\d+)?(?:\[\w*\])*$", re.I)
CURRENCY = r"(?:[€$£¥]|EUR|USD|GBP|CHF|JPY|CAD|AUD|SEK|NOK|DKK|PLN)"
SUM = re.compile(rf"{CURRENCY}?\s?[-+]?\d{{1,12}}(?:[.,'\s]\d{{1,3}}){{0,5}}\s?{CURRENCY}?", re.I)
PHONE = re.compile(r"\+?\(?\d{1,4}\)?(?:[\s./-]?\(?\d{1,4}\)?){1,5}")
# The pairs of letters that words of our languages are made of. In a code taken by chance most are others.
PAIRS = frozenset(re.findall("..", (
    "abacadafagaialamanaparasatauavazbbbebiblbobrcacccechcickclcocrctcudadedidodrdseaecedeeefegeielemeneperesetev"
    "fafefifofrgagegggiglgngogrguhahehihoiaibicidieifigiliminioipirisitiuivizkelalelillloltlulvlymambmemimmmompna"
    "ncndnenfngninnnonsntnunvocodogoiolomonoooporosotouovowpapepiplpoppprpuqurarcrdrerirlrmrnrorrrsrtrurvrysascse"
    "sisksospssstsutatethtitotrtstttuuaudueuiulunuoupurusutvavevivowawewhwizazizz")))
# How long the number of a bank account is in each country. Of codes taken by chance one in a hundred adds up.
ACCOUNTS = dict(AT=20, BE=16, BG=22, CH=21, CY=28, CZ=24, DE=22, DK=18, EE=20, ES=24, FI=18, FR=27, GB=22, GR=27, HR=21, HU=28,
                IE=22, IS=26, IT=27, LI=21, LT=20, LU=20, LV=21, MC=27, MT=31, NL=18, NO=15, PL=28, PT=25, RO=24, SE=24, SI=19,
                SK=24, SM=27, TR=26, UA=29)
MONEY = re.compile(r"\D{0,5}\d[\d.,'\s]*\D{0,5}")
SKEW_S = 120


class Unread(Exception):
    """The request cannot be read for certain."""


# ------------------------------------------------------------------------------------ reading a request
def body(params, on_disk=b"\0"):
    """The bytes a request carries, or None when Chromium does not tell them."""
    request = params["request"]
    parts = request.get("postDataEntries")
    if parts is None:
        return None if request.get("hasPostData") else b""
    # A file on the disk is not read by the browser until it leaves.
    return b"".join(base64.b64decode(part["bytes"]) if "bytes" in part else on_disk for part in parts)


def header(params, name):
    return next((value for key, value in params["request"]["headers"].items() if key.lower() == name), "")


def words(data):
    """Bytes as text, where that is all they are."""
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        raise Unread() from None
    if re.search(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]", text.replace("\r\n", "\n")):
        raise Unread()
    return text


def pairs(text):
    try:
        return parse_qsl(text, keep_blank_values=True, encoding="utf-8", errors="strict")
    except ValueError:
        raise Unread() from None


def carried(data, kind, on_disk):
    """The values in the body of a request as (name, text) and (name, (file name, bytes, kind of file))."""
    if not data:
        return []
    parts = PARTS_TYPE.fullmatch(kind)
    if parts:
        line, found = b"--" + parts[1].encode(), []
        if not data.startswith(line + b"\r\n") or not data.rstrip(b"\r\n").endswith(b"\r\n" + line + b"--"):
            raise Unread()
        for part in data.rstrip(b"\r\n")[len(line) + 2:-len(line) - 4].split(b"\r\n" + line + b"\r\n"):
            head, cut, content = part.partition(b"\r\n\r\n")
            said = PART.fullmatch(words(head))
            # Anything written in another way is something the site may read and this does not.
            if not cut or not said or line in content or said[4] and not said[2]:
                raise Unread()
            found.append((said[1], (said[3], content, said[4])) if said[2] else (said[1], words(content)))
        return found
    said = WORDS_TYPE.fullmatch(kind)
    if not said:
        raise Unread()
    if said[1].lower() == "application/x-www-form-urlencoded":
        return pairs(words(data))
    return [("", words(data))]


def once(items):
    if len({name for name, _ in items}) != len(items):
        # The site may read the one, and this the other.
        raise Unread()
    return dict(items)


def refuse(_):
    raise Unread()


def leaves(name, text, must=False):
    """A text, or each value in it when it is JSON. Numbers stay as they are written."""
    if text.lstrip()[:1] in ("{", "["):
        try:
            rest = [(name, json.loads(text, object_pairs_hook=once, parse_int=Number, parse_float=Number, parse_constant=refuse))]
        except (ValueError, RecursionError):
            if must:
                raise Unread() from None
            return [(name, text)]
        found = []
        while rest:
            at, value = rest.pop(0)
            if isinstance(value, dict) and value:
                rest = [(f"{at}.{inner}" if at else inner, one) for inner, one in value.items()] + rest
            elif isinstance(value, list) and value:
                rest = [(at, one) for one in value] + rest
            elif isinstance(value, str) and not isinstance(value, Number):
                found += leaves(at, value)
            else:
                found.append((at, str(value) if isinstance(value, Number) else str(value).lower() if isinstance(value, bool) else ""))
        return found
    return [(name, text)]


class Number(str):
    __slots__ = ()


# ------------------------------------------------------------------------------------ what a value says
def flat(text):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", text)).strip()


def marked_up(text):
    """The words of a text with markup, and each piece of markup that is more than a form for them."""
    found, more, at = [], [], 0
    while at < len(text):
        cut = text.find("<", at)
        found.append(html.unescape(text[at:cut if cut >= 0 else None]))
        if cut < 0:
            break
        tag = TAG.match(text, cut)
        # A script, a comment, anything that is not surely a tag: from here on it is all told.
        if not tag or tag[2].lower() not in FORMATS:
            more.append(text[cut:])
            break
        said = [one for one in re.findall(r'[a-zA-Z-]+(?:="[^"]*")?', tag[3])
                if one.lower() not in ('dir="ltr"', 'dir="rtl"', 'dir="auto"')]
        more += [html.unescape(one) for one in said]
        found.append(" " if tag[2].lower() in BLOCKS else "")
        at = tag.end()
    return flat("".join(found)), more


def unpacked(text):
    """The bytes this stands for as base64, or None."""
    plain = text.rstrip("=").replace("-", "+").replace("_", "/")
    try:
        return base64.b64decode(plain + "=" * (-len(plain) % 4), validate=True)
    except (binascii.Error, ValueError):
        return None


def readable(data):
    """Whether these bytes say anything to a person. A few that are no letter do not hide the rest."""
    text = data.decode("utf-8", "replace")
    return (len(text) > 2 and sum(char.isprintable() and char != "\ufffd" for char in text) > len(text) * 0.75
            or bool(re.search(rb"[ -~]{9}", data)))


def turns(text):
    """How often the kind of letter changes. In words it seldom does, in a random code all the time."""
    kinds = ["d" if char.isdigit() else "u" if char.isupper() else "l" if char.islower() else "s" for char in text]
    return sum(a != b for a, b in zip(kinds, kinds[1:])) / max(1, len(kinds) - 1)


def account(text):
    """Whether this is the number of a bank account, however it is broken up."""
    plain = re.sub(r"[\W_]", "", text).upper()
    return bool(re.fullmatch(r"[A-Z]{2}\d\d[A-Z0-9]{11,30}", plain)) and len(plain) == ACCOUNTS.get(plain[:2]) and int("".join(str(int(one, 36)) for one in plain[4:] + plain[:4])) % 97 == 1


def code(text):
    """Whether this is a random code, that says nothing to a person. Never a number, never words."""
    if re.fullmatch(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", text) or re.fullmatch(r"[0-9a-f]{16,128}", text):
        plain = text.replace("-", "")
        return turns(plain) > 0.25 and len(set(plain)) > 6 and not readable(bytes.fromhex(plain[:len(plain) // 2 * 2]))
    # One piece: whatever is cut by points or strokes was put together from parts that may say something.
    if not re.fullmatch(r"[\w+/-]{20,4096}={0,2}", text, re.A) or len(re.findall(r"[-_+/]", text)) > len(text) / 10 + 1:
        return False
    if not all(re.search(kind, text) for kind in ("[a-z]", "[A-Z]", "[0-9]")) or re.search(r"\d{4}", text) or account(text):
        return False
    return turns(text) > 0.4 and not readable(unpacked(text) or b"")


def wordy(text):
    """Whether these are words and numbers from the first letter to the last, and nothing else."""
    there = missed = 0
    for one in filter(None, re.split(r"[\W_]+", text)):
        if SUM.fullmatch(one):
            continue
        # A digit among letters, as in a key.
        if not one.isalpha():
            return False
        # No key is written with accents, or in another alphabet.
        for part in re.findall(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])|[A-Z]", one) if one.isascii() else ():
            there += len(part) - 1
            missed += sum(part[at:at + 2].lower() not in PAIRS for at in range(len(part) - 1)) + (len(part) == 1 < len(one))
    # Rare pairs are in words as well. The shorter the text, the less it proves.
    return missed <= max(0, there - 6) / 4


def plain(text):
    """What a person reads in a value that goes by the name of a key: all of it, when the whole of it surely is an
    address, an amount, a phone number, a bank account or words. None otherwise: a piece of a key is never shown."""
    for _ in range(3):
        try:
            text, before = unquote(text, errors="strict"), text
        except UnicodeDecodeError:
            return None
        if text == before:
            break
    digits = sum(char.isdigit() for char in text)
    if ADDRESS.fullmatch(text) or account(text) or SUM.fullmatch(text) or PHONE.fullmatch(text) and digits <= 15:
        return text
    return text if text.isprintable() and any(map(str.isalpha, text)) and wordy(text) else None


def packed(text):
    """The words in the memory of a page, as some servers keep it in a form: long, and unreadable as it is."""
    data = unpacked(text) if len(text) > MAX_ADDED and re.fullmatch(r"[\w+/-]+={0,2}", text, re.A) else None
    return None if data is None else [one.decode() for one in re.findall(rb"[ -~]{12,}", data)]


def token(text):
    """What a signed token says: anybody can read it. The signature, which makes it a key, is left out."""
    parts = text.split(".")
    if len(parts) != 3 or not all(re.fullmatch(r"[\w-]+", one, re.A) for one in parts):
        return None
    try:
        said = [words(unpacked(one) or b"\0") for one in parts[:2]]
        return " ".join(said) if all(isinstance(json.loads(one), dict) for one in said) and not readable(unpacked(parts[2]) or b"") else None
    except (Unread, ValueError, RecursionError):
        return None


def now(text):
    """Whether this is the time it is, to the second at least: nothing else anybody could mean."""
    if re.fullmatch(r"\d{13}", text):
        return abs(int(text) / 1000 - time.time()) < SKEW_S
    if re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)", text):
        try:
            return abs(datetime.datetime.fromisoformat(text).timestamp() - time.time()) < SKEW_S
        except ValueError:
            return False
    return False


def moment(text):
    """The point in time this can stand for, in the time of this computer and its browser, or None."""
    try:
        if re.fullmatch(r"1[5-9]\d{8}(?:\d{3})?", text):
            return datetime.datetime.fromtimestamp(int(text[:10]))
        if re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,6})?)?(?:Z|[+-]\d\d:?\d\d)?", text):
            found = datetime.datetime.fromisoformat(text)
            return found.astimezone().replace(tzinfo=None) if found.tzinfo else found
    except (ValueError, OverflowError, OSError):
        pass
    return None


def day(text):
    """A date alone, as sites write them: the year first, or last after the day."""
    first, last = (re.fullmatch(shape, text) for shape in (r"(\d{4})-?(\d\d)-?(\d\d)", r"(\d\d?)[/.-](\d\d?)[/.-](\d{4})"))
    try:
        return datetime.date(*map(int, first.groups() if first else reversed(last.groups()))) if first or last else None
    except ValueError:
        return None


def number(text):
    """The number this is, however it is written. One that can be read in two ways is none."""
    plain = re.fullmatch(r"-?\d{1,15}(?:[.,]\d{1,2})?", text)
    return decimal.Decimal(text.replace(",", ".")) if plain else None


def same(shown, sent):
    """Whether a number, a date or a time of the card is what is sent, only written in another way."""
    if number(shown) is not None:
        return number(shown) == number(sent)
    at, there = moment(shown), moment(sent)
    if at:
        return bool(there) and at.replace(second=0, microsecond=0) == there.replace(second=0, microsecond=0)
    if day(shown):
        return day(shown) in (day(sent), there and there.date())
    return bool(re.fullmatch(r"\d\d:\d\d", shown) and there) and shown == there.strftime("%H:%M")


def amount(text):
    return bool(MONEY.fullmatch(text)) or bool(re.fullmatch(r"(?:true|false)", text))


def quiet(text):
    """Whether a value the page hides says nothing at all."""
    return not text or code(text)


def told(name, value):
    """One value beside the draft, as a card tells it."""
    signed = token(value.partition(" ")[2] if name.lower() == "authorization" and value.count(" ") == 1 else value)
    if signed:
        return dict(name=name, value=signed, what="token")
    if value and LOCKED.search(name):
        said = plain(value)
        if said is None:
            return dict(name=name, value="", what="access", length=len(value))
        value = said
    if code(value) or now(value):
        return dict(name=name, value=value, what="code" if code(value) else "time")
    at = moment(value)
    return dict(name=name, value=value, **({"local": at.strftime("%Y-%m-%d %H:%M")} if at else {}))


def fits(one):
    """Whether a card can show this value whole."""
    return len(one["value"]) <= (MAX_CODE if one.get("what") == "code" else MAX_ADDED) and len(one["name"]) <= 200


def simple(name):
    return not name or name.count(".") < 6 and all(NAME.fullmatch(one) for one in name.split("."))


def key(name):
    return re.sub(r"[\W_]+", "", name.rpartition(".")[2]).lower()


# ------------------------------------------------------------------------------------ a draft a person read
class Draft:
    """The one request that sends what the card showed. Everything else that would change something stays.

    `found` is what the page held at the yes: its fields, what it hides, its secrets and its form.
    """

    def __init__(self, found, files=None):
        # What is in each file of the card, by the place of its field.
        self.files = files or {}
        self.fields, self.hidden, self.secrets = found["fields"], found["hidden"], found["secrets"]
        self.form, self.here, self.agent = (found.get(one) for one in ("form", "here", "agent"))
        # A choice without a name is not sent by the browser: the card says so from the start.
        self.idle = [self.left(field) for field in self.fields if self.form and field["kind"] == "choice" and not field.get("name")]
        # Where the form sends, as the card tells it.
        verb = (self.form or {}).get("method", "").upper() or "GET"
        self.home = self.place(verb, self.form["url"] if verb == "POST" else self.form["url"].partition("?")[0]) if self.form else None
        self.approved = [*self.idle, *([self.home] if self.home else [])]
        self.on_disk, self.bare = secrets.token_bytes(24), found.get("bare")
        # `after`: the page wanted to change something more once the draft had left.
        self.found, self.after, self.request, self.adds = False, False, None, []
        # Whether a card could show all of what was read last.
        self.whole = False

    @staticmethod
    def place(method, url):
        """Where a request goes on its site, whole: an address can carry a sum or a person as well as any value."""
        path = unquote("".join(url.partition(urlsplit(url).netloc)[2:]))
        return dict(name="", value=path if method == "POST" else f"{method} {path}", what="address")

    @staticmethod
    def left(field):
        """A field of the card that does not leave with the rest."""
        return dict(name=field["label"], value=field.get("said") or field["value"], what="left")

    @property
    def unseen(self):
        """What the page would send without showing it, for the card. What says nothing is told apart."""
        found = [self.home] if self.home else []
        for name, value in self.hidden:
            said = next((more for field in self.fields if (more := self.says(field, value)) is not None and not amount(value)), None)
            inside = packed(value) if said is None else None
            if inside is not None:
                found += [dict(name=name, value=" … ".join(inside), what="words")] if inside else []
                found.append(dict(name=name, value=value, what="code", quiet=True))
            elif said is None:
                found.append(dict(told(name, value), **(dict(quiet=True) if quiet(value) and simple(name) else {})))
            else:
                found += [dict(one, quiet=True) for one in said]
        for field in self.fields:
            if "html" in field:
                found += [dict(name=field["label"], value=more, quiet=True)
                          for more in marked_up(field["html"])[1] if not self.links(more)]
        found += [dict(one, quiet=True) for one in self.idle]
        return [one for at, one in enumerate(found) if one not in found[:at]]

    def on_paper(self, params):
        """The body with the files the card showed, as they were read for it, where Chromium only names them."""
        there, contents = set(), []
        for _, value in carried(body(params, self.on_disk), header(params, "content-type"), self.on_disk):
            if isinstance(value, tuple) and value[1] == self.on_disk:
                at = self.attached(value, there)
                there.add(at)
                contents.append(self.files.get(at))
        parts = params["request"].get("postDataEntries") or []
        if None in contents or len(contents) != sum("bytes" not in part for part in parts):
            return None
        contents = iter(contents)
        return b"".join(base64.b64decode(part["bytes"]) if "bytes" in part else next(contents) for part in parts)

    def judge(self, params, form, asks=False):
        """`send`: exactly the draft. `differs`: some of it, or more than it. `other`: nothing of it."""
        self.adds, self.whole = [], False
        # A word the page says as it goes on, and to which it hears no answer: no message needs one. Where a person
        # can still be asked, they are: a button may well delete something in this way.
        aside = params.get("resourceType") == "Ping" and not asks
        try:
            data = body(params, self.on_disk)
            if data is None:
                raise Unread()
            values = carried(data, header(params, "content-type"), self.on_disk)
        except Unread:
            self.after |= self.found and not aside
            # It stays, whatever it is. Only a form is surely the message.
            return "differs" if form else "other"
        method, url = params["request"]["method"], params["request"]["url"].split("#")[0]
        own = form and self.form
        if own and (self.form["method"].upper() or "GET") not in ("POST",):
            address, _, query = url.partition("?")
            try:
                values = pairs(query)
            except Unread:
                return "differs"
            url = address
        try:
            more, whole, any_of_it = self.compare(values, method, url, params, own)
        except Unread:
            self.after |= self.found and not aside
            return "differs" if form else "other"
        # Where nobody can write, all that a press sends for good is the message.
        if not (form or any_of_it or self.bare and not aside):
            self.after |= self.found and not aside
            return "other"
        if self.found:
            self.after = True
            return "differs"
        # A new card may ask only about a message that is all there.
        more = [one for one in more if one != self.home]
        self.whole = whole and len(more) <= MAX_ADDS and all(map(fits, more))
        self.adds = more if self.whole else []
        if not whole or any(one not in self.approved for one in more):
            return "differs"
        self.found, self.request = True, params.get("networkId")
        return "send"

    # -------------------------------------------------------------------------------- the comparison
    def compare(self, values, method, url, params, own):
        """(what is more than the card told, whether all of the draft is there, whether any of it is)."""
        if own:
            kind = header(params, "content-type").split(";")[0]
            wanted = self.form["enctype"].lower()
            wanted = wanted if wanted in ("multipart/form-data", "text/plain") else "application/x-www-form-urlencoded"
            sends = (self.form["method"].upper() or "GET") == "POST"
            if (method != ("POST" if sends else "GET") or url != (self.form["url"] if sends else self.form["url"].partition("?")[0])
                    or sends and kind and kind != wanted):
                return [], False, True
            left, place = list(self.form["entries"]), [self.home]
            values = [one for one in values if not self.sealed(one, left)]
            # What the form held at the yes and is not there any more.
            gone = [name for name, value in left if value not in ("", None)]
            seen = [(name, value) for name, value in self.form["entries"] if [name, value] not in left and (name, value) not in left]
        else:
            gone, seen, place = [], [], []
            values = self.spoken(values, method, url, params) + values
        more, there, any_of_it = place, set(), bool(seen)
        written = any(field["kind"] in ("text", "file") for field in self.fields)
        for name, value in seen:
            there |= {at for at, field in enumerate(self.fields) if (
                field.get("name") == name and (isinstance(value, dict) or field["kind"] == "secret" or value == field["value"])
                or not field.get("name") and isinstance(value, str) and self.says(field, value) is not None)}
        sent = set(there)
        for name, value in values:
            if isinstance(value, dict):
                more.append(value)
                continue
            if isinstance(value, tuple):
                at = self.attached(value, there)
                if at is None and (value[0] or value[1]):
                    # Not a file the card showed.
                    return [], False, True
                there |= {at} - {None}
                any_of_it = True
                continue
            for inner, one in self.split(name, value):
                adds, at = self.weigh(inner, one)
                # What a form already sent of the card does not go a second time.
                more += [told(inner, one)] if at and at <= sent else adds
                # The name of a file is not the file.
                there |= {field for field in at if self.fields[field]["kind"] != "file" and (
                    len(self.people(self.fields[field]["value"]).keys() - {None}) < 2 or flat(one) == flat(self.fields[field]["value"]))}
                any_of_it |= bool(at) or not written and (url == (self.form or {}).get("url") or bool(one) and any(
                    one == held for _, held in self.hidden))
        pieces, told_as = self.pieces(values, there), set()
        there |= pieces.keys()
        cut = [one for run in pieces.values() for one in run]
        # What is told may be a number or a date of the card in other clothes: then nothing is missing.
        for at, field in enumerate(self.fields):
            if at not in there and field["kind"] == "text" and any(
                    not one.get("what") and same(field["value"], one["value"]) for one in more):
                told_as.add(at)
        there |= told_as
        for name, value in cut:
            # Each piece once: the same words a second time are something more.
            if dict(name=name, value=value) in more:
                more.remove(dict(name=name, value=value))
        any_of_it |= bool(pieces)
        whole = True
        for at, field in enumerate(self.fields):
            if at in there or field["kind"] in ("link", "secret") or self.listed(at, values):
                continue
            if (field["kind"] == "choice" or own and not field.get("name")) and (not own or field.get("name") not in gone):
                more.append(self.left(field))
            else:
                whole = False
        more += [dict(name=name, value="", what="left") for name in gone
                 if not any(field.get("name") == name for field in self.fields)]
        return [one for at, one in enumerate(more) if one not in more[:at]], whole, any_of_it or whole and bool(told_as)

    def pieces(self, values, there):
        """The texts of the card that a program sends cut in paragraphs, each with all its pieces.

        Every text in that very place of the request must be one of them: together, in this order, they are
        the whole text, with nothing before, between or after.
        """
        found = {}
        for name, value in values:
            if not isinstance(value, str) or value.lstrip()[:1] not in ("{", "["):
                continue
            runs = {}
            for inner, one in self.split(name, value):
                runs.setdefault(inner, []).append((inner, one))
            for at, field in enumerate(self.fields):
                if at in there or at in found or field["kind"] != "text" or amount(field["value"]) or self.people(field["value"]):
                    continue
                for run in runs.values():
                    if len(run) > 1 and self.joined(flat(field["value"]), [flat(one) for _, one in run]):
                        found[at] = run
                        break
        return found

    @staticmethod
    def joined(text, pieces):
        at = 0
        for piece in filter(None, pieces):
            before, rest = text[:at], text[at:].lstrip()
            # Cut in the middle of a word or of a number it says something else.
            if not rest.startswith(piece) or before and rest == text[at:] and (
                    before[-1].isalnum() and rest[0].isalnum() or re.search(r"\d\S*$", before) and re.match(r"\S*\d", rest)):
                return False
            at = len(text) - len(rest) + len(piece)
        return not text[at:].strip()

    def sealed(self, one, left):
        """Whether the browser sends just what the form held. Each value counts once."""
        name, value = one
        for at, (known, held) in enumerate(left):
            if known != name:
                continue
            if isinstance(held, dict) and isinstance(value, str):
                same = "point" in held and re.fullmatch(r"\d{1,4}", value)
            elif isinstance(held, dict):
                same = value[0] == self.escaped(held.get("file", "")) and (not value[0] and not value[1] or self.attached(value, ()) is not None)
            elif isinstance(value, tuple) or held is None:
                same = False
            else:
                same = value.replace("\r\n", "\n") == held.replace("\r\n", "\n").replace("\r", "\n")
            if same:
                left.pop(at)
                return True
        return False

    def split(self, name, value):
        """The values in one value. The words of the draft, and what the page hides, stay whole."""
        if any(field["value"] == value for field in self.fields) or any(value == held for _, held in self.hidden):
            return [(name, value)]
        return leaves(name, value, must=not name)

    def spoken(self, values, method, url, params):
        """What a script says with where and how it sends."""
        place, found = self.place(method, url), []
        if place != self.home:
            # Each value in the address is told by its name, like any other.
            place = self.place(method, url.partition("?")[0])
            found += pairs(urlsplit(url).query)
        found.insert(0, ("", place))
        for name, value in params["request"]["headers"].items():
            low = name.lower()
            if (low.startswith("sec-") or low == "x-requested-with" and value == "XMLHttpRequest"
                    or low in OWN_HEADERS and not self.odd(low, value)):
                continue
            found.append(("", told(name, value)))
        return found

    def odd(self, name, value):
        """Whether a script wrote something of its own where the browser writes."""
        if name == "accept":
            return not ACCEPT.fullmatch(value)
        if name == "accept-language":
            return not LANGUAGE.fullmatch(value)
        if name == "user-agent":
            return value != self.agent
        if name == "referer":
            place = urlsplit(self.here or "")
            return value.split("#")[0] not in (self.here, f"{place.scheme}://{place.netloc}/")
        return name in ("cache-control", "pragma", "priority") and not re.fullmatch(r"no-cache|no-store|max-age=0|u=\d(?:, i)?", value)

    def weigh(self, name, value):
        """(what to tell of this value, which fields of the card it is)."""
        if not value:
            return ([] if simple(name) else [dict(name=name, value="")]), set()
        there, best = set(), None
        for at, field in enumerate(self.fields):
            if field["kind"] == "secret":
                continue
            more = self.says(field, value)
            if more is None or not self.fits(at, name, value):
                continue
            there.add(at)
            best = more if best is None or len(more) < len(best) else best
        told_name = [] if simple(name) else [dict(name=name, value="")]
        if there and not self.elsewhere(name, there):
            return [*best, *told_name], there
        if value in self.secrets or any(
                value == held and key(known) == key(name) for known, held in self.hidden):
            return told_name, set()
        return [told(name, value)], set()

    def elsewhere(self, name, there):
        """Whether this goes by the name of another field of the card."""
        named = {at for at, field in enumerate(self.fields) if field.get("name") == name and field["kind"] in ("text", "choice")}
        return bool(name) and bool(named) and not named & there

    def fits(self, at, name, value):
        """A number, or one of several addresses, may not change its place: it must keep its own name."""
        field = self.fields[at]
        own = key(name) in {key(field.get("name") or ""), key(field["label"])} - {""}
        if own:
            return True
        if amount(value) or field["kind"] == "choice" and value in ("on", "1"):
            return False
        people = [one for one in self.fields if one["kind"] == "text" and ADDRESS.search(one["value"]) and len(one["value"]) < 500]
        return not (field in people and len(people) > 1)

    def says(self, field, value):
        """None when it is not what this field shows, or else the markup that comes with it."""
        shown = field["value"]
        if value in (shown, field.get("said")):
            return []
        if field["kind"] != "text":
            return None
        plain = re.sub("[\u200b\ufeff]", "", shown)
        if flat(value) in (flat(shown), flat(plain)):
            return []
        people = self.people(shown)
        if people and (value.lower() in people or people.get(None) == flat(value)):
            return []
        if "<" not in value and "&" not in value:
            return None
        text, more = marked_up(value)
        if text not in (flat(shown), flat(plain)):
            return None
        known = marked_up(field["html"])[1] if "html" in field else []
        return [dict(name=field["label"], value=one) for one in more if one not in known and not self.links(one)]

    def links(self, more):
        """Whether this markup is a link the card shows, whole."""
        cut = re.fullmatch(r'(?:href|src)="([^"]*)"', more)
        return bool(cut) and any(field["kind"] == "link" and field["value"] == cut[1] for field in self.fields)

    @staticmethod
    def people(shown):
        """The addresses in a field that holds nothing else, and under None the name before a single one."""
        found = {}
        for one in filter(str.strip, re.split(r"[,;\n]", shown)):
            said = re.fullmatch(rf"\s*(?:\"?([^\"<>@]*?)\"?\s*<({ADDRESS.pattern})>|({ADDRESS.pattern}))\s*", one)
            if not said:
                return {}
            found[(said[2] or said[3]).lower()] = said[1]
        if len(found) == 1 and any(found.values()):
            found[None] = flat(next(iter(found.values())))
        return found

    def listed(self, at, values):
        """A list of addresses may travel one by one, and none may stay behind."""
        people = set(self.people(self.fields[at]["value"])) - {None} if self.fields[at]["kind"] == "text" else set()
        sent = {one.lower() for name, value in values if isinstance(value, str) for _, one in self.split(name, value)}
        return len(people) > 1 and people <= sent

    @staticmethod
    def escaped(name):
        return name.replace("\r\n", "\n").replace("\n", "%0D%0A").replace('"', "%22")

    def attached(self, file, there):
        """Which file of the card this is. One still on the disk is known by its name only."""
        name, content, kind = file
        return next((at for at, field in enumerate(self.fields) if field["kind"] == "file" and at not in there
                     and self.escaped(field["value"]) == name and kind in (field["mime"] or "application/octet-stream", None) and (
                         content == self.on_disk or hashlib.sha256(content).hexdigest() == field["hash"])), None)
