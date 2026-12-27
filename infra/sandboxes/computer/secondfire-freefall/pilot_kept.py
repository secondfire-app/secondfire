"""What outlives the browser of a job, which starts empty and goes away: the cookies by which a site knows that the
saved login signed in there, and the files the job downloaded. Neither is written anywhere else on this computer.
"""
import contextlib
import json
import os
import shutil
import stat
import time
from pathlib import Path
from urllib.parse import urlsplit

import page_secrets
from pilot_client import close_tabs, tabs
from pilot_guard import there

# The most one site may have, and all of them: an answer to the server has a limit of its own.
MOST_SITE, MOST_ALL = 150_000, 350_000
MOST_FILE, MOST_FILES = 25 << 20, 10
# How long all of it may take, and a file that is still on its way.
ENDS_S, ARRIVES_S = 12, 8
# How long the pages of the person may take to be gone.
CLOSES_S = 8


def of(cookie, host):
    """Whether a browser sends it to this address."""
    domain = cookie["domain"].lower()
    return f".{host}".endswith(domain) if domain.startswith(".") else domain == host


def host_of(site):
    parts = urlsplit(site)
    return parts.hostname if parts.scheme == "https" else None


def put(port, signed):
    """Before the first page: the sites know this browser again. None of it ever travels without https."""
    with contextlib.closing(page_secrets.connect(port)) as client:
        for one in signed:
            host = host_of(one["site"])
            for cookie in one["cookies"]:
                if not host or not of(cookie, host):
                    continue
                given = dict(cookie, secure=True)
                if not cookie["domain"].startswith("."):
                    given.update(url=one["site"] + "/")
                    del given["domain"]
                # One that this browser does not take is one the site has to give again.
                with contextlib.suppress(RuntimeError):
                    client.call("Storage.setCookies", {"cookies": [given]})


def take(client, sites):
    """The cookies of these sites. One that has more than is kept is left out, and starts anew the next time."""
    there, found, total = client.call("Storage.getCookies")["cookies"], [], 0
    for site in sites:
        host, mine = host_of(site), []
        for cookie in there:
            # One of a frame inside another site says nothing of who signed in here.
            if not host or not cookie["name"] or cookie.get("partitionKey") or not of(cookie, host):
                continue
            mine.append(dict({key: cookie[key] for key in ("name", "value", "domain", "path", "httpOnly")},
                             **(dict(sameSite=cookie["sameSite"]) if cookie.get("sameSite") else {}),
                             **({} if cookie.get("session") or cookie["expires"] <= 0 else dict(expires=cookie["expires"]))))
        size = len(json.dumps(mine))
        if size <= MOST_SITE and total + size <= MOST_ALL and len(mine) <= 200:
            total += size
            found.append(dict(site=site, cookies=mine))
    return found


def only(browser, url):
    """The person gave the browser back. Close all that they left, unread, and keep only how this one site knows them.
    False when something of theirs may still be there: then nothing of Pilot comes near it."""
    try:
        with contextlib.closing(page_secrets.connect(browser.cdp_port())) as client:
            empty = client.call("Target.createTarget", {"url": "about:blank"})["targetId"]
            end = time.monotonic() + CLOSES_S
            # A page that goes away can still open another one.
            while left := {target: one for target, one in there(client).items() if target != empty}:
                if time.monotonic() >= end:
                    return False
                close_tabs(client, {target for target, one in left.items() if one["type"] == "page"}, 2)
                for target in (target for target, one in left.items() if one["type"] != "page"):
                    with contextlib.suppress(RuntimeError):
                        client.call("Target.closeTarget", {"targetId": target})
                time.sleep(0.02)
            parts = urlsplit(url)
            kept = take(client, [f"{parts.scheme}://{parts.netloc}"])
            client.call("Storage.clearCookies")
            put(browser.cdp_port(), kept)
        # What they downloaded is theirs, and the bot never gets it.
        for one in downloads().iterdir() if downloads().is_dir() else ():
            shutil.rmtree(one) if one.is_dir() and not one.is_symlink() else one.unlink()
        return True
    except Exception:  # noqa: BLE001 - whatever it was, nobody knows what is still there.
        return False


def downloads():
    return Path(os.environ.get("HOME") or "/nonexistent") / "Downloads"


def arriving(folder):
    return [one for one in folder.glob("*") if one.name.endswith(".crdownload")] if folder.is_dir() else []


def files(browser, folder):
    """What the job downloaded, each under a safe name of its own, or why it stays behind."""
    found, late = [], len(arriving(folder))
    entries = sorted((one for one in folder.iterdir() if not one.name.startswith(".")), key=lambda one: one.lstat().st_mtime)
    for one in entries:
        about = one.lstat()
        if one.name.endswith(".crdownload") or not stat.S_ISREG(about.st_mode) or about.st_nlink != 1:
            continue
        name = browser.download_name(one.name)
        if name != one.name:
            name = browser.free_name(str(folder), name, set())
            one.rename(folder / name)
        why = "large" if about.st_size > MOST_FILE else "many" if sum("why" not in told for told in found) >= MOST_FILES else None
        found.append(dict(name=name, **(dict(why=why) if why else {})))
    # Until it is there, the browser gives it a name of its own.
    return [*found[:2 * MOST_FILES - 1], *([dict(name="download", why="unfinished")] if late else [])]


def leave(browser, args, reply):
    """At a sure end: close every page, take what is kept, and end the browser. Nothing of it runs after this."""
    ended = reply.get("ended") or {}
    if not (ended.get("sure") or ended.get("none")):
        return reply
    until, folder = time.monotonic() + ENDS_S, downloads()
    # Whatever goes wrong here changes nothing of how the job ended.
    with contextlib.suppress(Exception), contextlib.closing(page_secrets.connect(browser.cdp_port())) as client:
        close_tabs(client, set(tabs(client)), 3)
        kept = take(client, args["keep"]) if args.get("keep") else None
        found = []
        if args.get("files") and folder.is_dir():
            waits = min(until, time.monotonic() + ARRIVES_S)
            while arriving(folder) and time.monotonic() < waits:
                time.sleep(0.05)
        shut(client, until)
        if args.get("files") and folder.is_dir():
            found = files(browser, folder)
        ended.update(**(dict(kept=kept) if kept is not None else {}), **(dict(files=found) if found else {}))
    return reply


def shut(client, until):
    """It answers no more once it is gone."""
    with contextlib.suppress(Exception):
        client.call("Browser.close")
    while time.monotonic() < until:
        try:
            client.call("Browser.getVersion", timeout_s=1)
        except Exception:  # noqa: BLE001 - the line is closed.
            return
        time.sleep(0.05)
    raise RuntimeError("The browser is still there")
