"""What a press tried to send, kept as it was, so that a later yes lets out exactly that, and once.

The page is closed as soon as something of it was held: nothing of it can try again while a person reads
the card, nor after a no. So the photo leaves from an empty document of the same site, put there without
asking the site for anything, and Chromium lets the photo take the place of what that document sends.

The photo can hold keys and private words. It stays in the memory of this computer, unreadable without a
key that only the server has, and the server also keeps its fingerprint. The bot can run commands here:
at worst it can throw the photo away.
"""
import base64
import contextlib
import hashlib
import json
import os
import re
import secrets
import subprocess
import tempfile
import time
from pathlib import Path

import page_secrets
from pilot_draft import OWN_HEADERS

FOLDER = Path("/dev/shm" if os.path.isdir("/dev/shm") else tempfile.gettempdir()) / f"secondfire-photo-{os.getuid()}"
MOST = 12 * 1024 * 1024
BLANK = "about:blank"
# Only what a script may write by itself: the rest of the photo takes its place on the way out.
SEND = """(spec) => {
  if (spec.form && spec.method === 'GET') return void location.assign(spec.url);
  if (spec.form) {
    const form = document.createElement('form');
    Object.assign(form, { method: spec.method, action: spec.url });
    (document.body ?? document.documentElement).append(form);
    return void HTMLFormElement.prototype.submit.call(form);
  }
  void fetch(spec.url, { method: spec.method, headers: spec.headers, credentials: 'include',
    ...(spec.full && { body: 'x' }) }).catch(() => {});
}"""


class Lost(Exception):
    """There is no such photo any more, or it is not the one the card showed."""


def cookies(client, session, url, salt):
    """Which cookies the browser would send there, as a fingerprint: whoever is signed in is in them."""
    found = client.call("Network.getCookies", {"urls": [url]}, session_id=session)["cookies"]
    kept = sorted([one["name"], one["value"], one["domain"], one["path"]] for one in found)
    return hashlib.sha256(json.dumps([salt, kept]).encode()).hexdigest()


def forget():
    """No photo outlives the question it was taken for."""
    with contextlib.suppress(OSError):
        for one in FOLDER.iterdir():
            one.unlink()


def scrambled(data, key):
    pad = hashlib.shake_256(key).digest(len(data))
    return (int.from_bytes(data, "big") ^ int.from_bytes(pad, "big")).to_bytes(len(data), "big")


class Photo:
    """One request, whole. As the `wire` of a gate it lets out itself and nothing else."""

    def __init__(self, found):
        self.found, self.after, self.request, self.adds = False, False, None, []
        self.all = found

    @classmethod
    def of(cls, params, form, data):
        """What Chromium shows of a request on hold, with its whole body. None when that is not known."""
        request = params["request"]
        if data is None or len(data) > MOST:
            return None
        return cls(dict(method=request["method"], url=request["url"].split("#")[0], form=form,
                        headers=[dict(name=name, value=value) for name, value in request["headers"].items()],
                        body=base64.b64encode(data).decode()))

    # ------------------------------------------------------------------------------ between two yeses
    def keep(self, expires_at, **more):
        """Put it away until then. What the server needs to have it back. None when there is no room for it."""
        key, name = secrets.token_bytes(32), secrets.token_hex(16)
        data = scrambled(json.dumps(dict(self.all, expiresAt=expires_at, **more)).encode(), key)
        try:
            FOLDER.mkdir(mode=0o700, exist_ok=True)
            forget()
            with open(os.open(FOLDER / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as file:
                file.write(data)
        except OSError:
            return forget()
        # Also when nobody ever asks for it again.
        left = str(max(1, int(expires_at / 1000 - time.time()) + 1))
        subprocess.run(["/bin/sh", "-c", '(sleep "$1"; rm -f "$2") &', "sh", left, str(FOLDER / name)], start_new_session=True,
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        return dict(name=name, key=key.hex(), hash=hashlib.sha256(data).hexdigest())

    @classmethod
    def take(cls, name, key, hash):
        """Have it back, once: from here on there is none."""
        try:
            if not re.fullmatch(r"[0-9a-f]{32}", name):
                raise Lost()
            data = (FOLDER / name).read_bytes()
            (FOLDER / name).unlink()
        except OSError:
            raise Lost() from None
        if not secrets.compare_digest(hashlib.sha256(data).hexdigest(), hash):
            raise Lost()
        found = json.loads(scrambled(data, bytes.fromhex(key)))
        if time.time() * 1000 >= found["expiresAt"]:
            raise Lost()
        return cls(found)

    # ------------------------------------------------------------------------------ on its way out
    def judge(self, params, form):
        request = params["request"]
        if (self.found or form != self.all["form"] or request["method"] != self.all["method"]
                or request["url"].split("#")[0] != self.all["url"]):
            self.after |= self.found and params.get("resourceType") != "Ping"
            return "differs"
        self.found, self.request = True, params.get("networkId")
        return "send"

    def filled(self):
        """What takes the place of the request of the empty document."""
        more = dict(postData=self.all["body"]) if self.all["body"] else {}
        return dict(url=self.all["url"], method=self.all["method"], headers=self.all["headers"], **more)

    def send(self, page):
        """Make the empty document ask for the same thing in the same way."""
        spec = {key: self.all[key] for key in ("url", "method", "form")}
        spec.update(full=bool(self.all["body"]), headers=[
            [one["name"], one["value"]] for one in self.all["headers"]
            if one["name"].lower() == "content-type" or one["name"].lower() not in OWN_HEADERS and not one["name"].lower().startswith("sec-")])
        page.cdp("Runtime.callFunctionOn", dict(functionDeclaration=SEND, executionContextId=page.client.context_id,
                                               arguments=[dict(value=spec)], userGesture=True))


class Stage(page_secrets.CdpClient):
    """Puts an empty document at an address. The site is not asked, and does not know."""
    address = None

    def _handle_event(self, message):
        if message.get("method") != "Fetch.requestPaused":
            return super()._handle_event(message)
        params = message["params"]
        ours = params["resourceType"] == "Document" and params["request"]["url"] == self.address
        method, more = ("Fetch.fulfillRequest", dict(responseCode=200, body="", responseHeaders=[
            dict(name="Content-Type", value="text/html"), dict(name="Cache-Control", value="no-store")])) if ours else (
            "Fetch.failRequest", dict(errorReason="Aborted"))
        self._send(1, json.dumps(dict(id=self._next_id, method=method, sessionId=message["sessionId"],
                                      params=dict(requestId=params["requestId"], **more))).encode())
        self._next_id += 1

    def put(self, target, address):
        self.address = address.split("#")[0]
        session = page_secrets.attach(self, target)
        self.call("Network.enable", session_id=session)
        self.call("Network.setBypassServiceWorker", {"bypass": True}, session_id=session)
        self.call("Fetch.enable", {"patterns": [{"urlPattern": "*"}]}, session_id=session)
        self.call("Page.navigate", {"url": address}, session_id=session, timeout_s=5)
        end = time.monotonic() + 5
        while page_secrets.main_frame(self, session)["url"] != self.address:
            if time.monotonic() >= end:
                raise TimeoutError("No empty document")
            time.sleep(0.02)
