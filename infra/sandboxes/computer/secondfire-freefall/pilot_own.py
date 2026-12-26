"""Whether a request carries something of this job: what Pilot wrote, what a card showed or a saved login.

A page whose request was stopped may stay open only when all of that request can be read and nothing in it is
of the job: such a page can say the same again when nobody looks. What cannot be read counts as of the job.
"""
import html
import re
from urllib.parse import unquote_plus

from pilot_draft import Unread, body, carried, flat, header, readable, turns, unpacked, words

# Shorter than this a text is in every request by chance. From the next length on, a piece of it is enough.
SHORTEST, PIECE = 4, 12
# More than this is not read, and a single code longer than that could hold anything.
MOST, MOST_CODE = 1 << 18, 128
CODES = re.compile(r"[\w+/-]{6,}={0,2}", re.A)
ESCAPES = re.compile(r"\\(?:u([0-9a-fA-F]{4})|([\"'/\\bfnrt]))")
# The last part of a signed code, which says nothing.
SIGNED = re.compile(r"\b(eyJ[\w-]+\.eyJ[\w-]+)\.[\w-]+", re.A)


def unescaped(text):
    """A text as JSON or a script writes it, also inside another one."""
    plain = ESCAPES.sub(lambda found: chr(int(found[1], 16)) if found[1] else " " if found[2] in "bfnrt" else found[2], text)
    return plain.encode("utf-16", "surrogatepass").decode("utf-16", "replace")


def inside(text):
    """What this text says when it is read in each way that a program may have written it."""
    for way in (unquote_plus, html.unescape, unescaped):
        yield way(text)
    for one in CODES.findall(SIGNED.sub(r"\1", text)):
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
    found = [request["url"], *(value for name, value in request["headers"].items() if name.lower() != "cookie")]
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
        self.shown = [self.alone(text) for text in {flat(text) for text in shown} if len(text) >= SHORTEST]
        self.pieces = None

    @staticmethod
    def alone(text):
        return re.compile(rf"(?<!\w){re.escape(text)}(?!\w)" if len(text) < PIECE else re.escape(text))

    def says(self, text):
        """Whether this text, however it is written, has something of the job in it."""
        if self.pieces is None:
            self.pieces = {text[at:at + PIECE] for text in self.long for at in range(len(text) - PIECE + 1)}
        for one in layers([text]):
            one = flat(one)
            small = one.casefold()
            if (any(found.search(small) for found in self.whole) or any(found.search(one) for found in self.shown)
                    or self.pieces and any(small[at:at + PIECE] in self.pieces for at in range(len(small) - PIECE + 1))):
                return True
        return False

    def within(self, params):
        """Whether this request has, or could have and nobody can tell."""
        try:
            return any([self.says(text) for text in texts(params)])
        except Unread:
            return True
