"""The one request that waits in the browser for a person's yes, exactly as the page made it.

Nothing is kept of it and nothing is made again: Chromium holds it, and a yes lets that very one go, once. It is
void as soon as the page gives it up, goes somewhere else or is closed, and when nobody answers in time.
"""
import base64
import hashlib
import json
import secrets
import time

# How long a person has to answer. Chromium was seen to keep a request on hold for longer than this.
WAITS_S = 600


def place(client, session):
    """Where a tab is, as the browser itself remembers it: another visit to the same address is another place."""
    known = client.call("Page.getNavigationHistory", session_id=session)
    entry = known["entries"][known["currentIndex"]]
    return entry["id"], entry["url"]


def cookies(client, session, url, salt):
    """Which cookies the browser would send there, as a fingerprint: whoever is signed in is in them."""
    found = client.call("Network.getCookies", {"urls": [url]}, session_id=session)["cookies"]
    kept = sorted([one["name"], one["value"], one["domain"], one["path"]] for one in found)
    return hashlib.sha256(json.dumps([salt, kept]).encode()).hexdigest()


class Hand:
    """As the `wire` of a gate it lets out nothing but itself."""

    def __init__(self, params, session, site, form, draft):
        self.params, self.session, self.site, self.form = params, session, site, form
        self.card, self.adds, self.request = draft.card, draft.adds, params.get("networkId")
        # Only the server is told this name, so nobody else can say that a person said yes.
        self.name, self.salt = secrets.token_hex(16), secrets.token_hex(16)
        self.expires = time.time() + WAITS_S
        # `over`: why it can not leave any more. `after`: its site wants it passed on to another one.
        self.over, self.found, self.after = None, False, False
        self.page = self.place = self.front = self.cookies = None
        # A file on the disk is read by the browser only as it leaves. What leaves is what the card was made from.
        parts = params["request"].get("postDataEntries") or []
        self.files = None if all("bytes" in part for part in parts) else draft.on_paper(params)
        self.whole = all("bytes" in part for part in parts) or self.files is not None

    @property
    def leaves(self):
        """The tab that is on its way to another page as long as this waits. Its page answers nothing until then."""
        return self.params["frameId"] if self.params["resourceType"] == "Document" else None

    @property
    def url(self):
        return self.params["request"]["url"]

    def judge(self, *_):
        return "other"

    def filled(self):
        return {} if self.files is None else dict(postData=base64.b64encode(self.files).decode())
