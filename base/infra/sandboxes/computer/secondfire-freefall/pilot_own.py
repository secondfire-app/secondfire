"""Whether a request carries something of this job: what Pilot wrote, what a card showed or a saved login.

A page whose request was stopped may stay open only when all of that request can be read and nothing in it is
of the job: such a page can say the same again when nobody looks. What cannot be read counts as of the job.
This knows what common sites do by mistake or habit. It is no defence against a page that hides what it says.
"""
import html
import json
import re
from urllib.parse import unquote_plus

from pilot_draft import OWN_HEADERS, Unread, body, carried, flat, header, readable, turns, unpacked, words

# Shorter than this a text is in every request by chance. From the next length on, a piece of it is enough.
SHORTEST, PIECE = 4, 12
# More than this is not read, and a single code longer than that could hold anything.
MOST, MOST_CODE = 1 << 18, 128
CODES = re.compile(r"[\w+/-]{6,}={0,2}", re.A)
ESCAPES = re.compile(r"\\(?:u([0-9a-fA-F]{4})|u\{([0-9a-fA-F]{1,6})\}|x([0-9a-fA-F]{2})|([\"'/\\bfnrt]))")
SIGNED = re.compile(r"\b(eyJ[\w-]+)\.(eyJ[\w-]+)\.([\w-]+)", re.A)
# The longest signature there is, of 512 bytes.
MOST_SIGNED = 683


def unescaped(text):
    """A text as JSON or a script writes it, also inside another one."""
    def said(found):
        code = found[1] or found[2] or found[3]
        return chr(min(int(code, 16), 0x10FFFF)) if code else " " if found[4] in "bfnrt" else found[4]

    plain = ESCAPES.sub(said, text)
    return plain.encode("utf-16", "surrogatepass").decode("utf-16", "replace")


def unsigned(found):
    """A signed code without its signature, which says nothing. Whatever only looks like one stays whole."""
    try:
        head, told = [json.loads(unpacked(one) or b"") for one in found.groups()[:2]]
    except ValueError:
        return found[0]
    signature = unpacked(found[3])
    signs = isinstance(head, dict) and "alg" in head and isinstance(told, dict) and len(found[3]) <= MOST_SIGNED
    return f"{found[1]}.{found[2]}" if signs and signature and not readable(signature) else found[0]


def inside(text):
    """What this text says when it is read in each way that a program may have written it."""
    for way in (unquote_plus, html.unescape, unescaped):
        yield way(text)
    for one in CODES.findall(SIGNED.sub(unsigned, text)):
        even = len(one) % 2 == 0 and re.fullmatch(r"[0-9a-fA-F]+", one)
        found = next((data for data in (bytes.fromhex(one) if even else None, unpacked(one)) if data and readable(data)), None)
        if found:
            yield found.decode("utf-8", "replace")
        elif len(one) > MOST_CODE and turns(re.sub(r"[-_/]", "", one)) > 0.25:
            raise Unread()


def layers(texts):
    """All of these, and all that is written inside them."""
    known, rest = set(), [(text, 0) for text in texts]
    while rest:
        text, deep = rest.pop()
        if text in known:
            continue
        known.add(text)
        yield text
        if deep < 5:
            rest += [(one, deep + 1) for one in inside(text)]


def texts(params):
    """Every text of a request: its address, what it says beside it, and its body."""
    request, data = params["request"], body(params)
    if data is None or len(data) > MOST or any("bytes" not in part for part in request.get("postDataEntries") or []):
        raise Unread()
    said = {name.lower(): value for name, value in request["headers"].items() if name.lower() != "cookie"}
    # The names that the browser writes itself are in every request.
    found = [request["url"], *said.values(), *(name for name in said if name not in OWN_HEADERS)]
    if header(params, "content-type").lower().startswith("multipart/"):
        for name, value in carried(data, header(params, "content-type"), b""):
            found += [name, value] if isinstance(value, str) else [name, value[0], words(value[1])]
    else:
        found.append(words(data))
    return found


class Own:
    """`wrote`: texts of Pilot and of the messages it was asked about. `shown`: anything else a card showed, which
    counts only when all of it is there."""

    def __init__(self, wrote=(), shown=()):
        wrote = {flat(text).casefold() for text in wrote}
        self.long = [text for text in wrote if len(text) >= PIECE]
        self.whole = [self.alone(text) for text in wrote if SHORTEST <= len(text) < PIECE]
        self.shown = [self.alone(text) for text in {flat(text).casefold() for text in shown} if len(text) >= SHORTEST]
        self.pieces = None

    @staticmethod
    def alone(text):
        """As a word of its own: letters may touch a number, as in EUR50000, but not make it a longer one."""
        def edge(char):
            return r"\d" if char.isdigit() else r"[^\W\d_]" if char.isalpha() else None

        before, after = edge(text[0]), edge(text[-1])
        if len(text) >= PIECE:
            before = after = None
        return re.compile((f"(?<!{before})" if before else "") + re.escape(text) + (f"(?!{after})" if after else ""))

    def says(self, text):
        """Whether this text, however it is written, has something of the job in it."""
        if self.pieces is None:
            self.pieces = {text[at:at + PIECE] for text in self.long for at in range(len(text) - PIECE + 1)}
        for one in layers([text]):
            small = flat(one).casefold()
            if (any(found.search(small) for found in (*self.whole, *self.shown))
                    or self.pieces and any(small[at:at + PIECE] in self.pieces for at in range(len(small) - PIECE + 1))):
                return True
        return False

    def within(self, params):
        """Whether this request has, or could have and nobody can tell."""
        try:
            return any([self.says(text) for text in texts(params)])
        except Unread:
            return True
