"""What outlives the browser of a job, which starts empty and goes away: the cookies by which a site knows that the
saved login signed in there, and the files the job downloaded. Neither is written anywhere else on this computer.
"""
import contextlib
import json
import os
import re
import shutil
import stat
import time
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

import page_secrets
from pilot_client import close_tabs, own_process, tabs
from pilot_guard import there

# The most one site may have, and all of them: an answer to the server has a limit of its own.
MOST_SITE, MOST_ALL = 150_000, 350_000
MOST_FILE, MOST_FILES = 25 << 20, 10
# How long all of it may take, and a file that is still on its way.
ENDS_S, ARRIVES_S = 12, 8
# How long the pages of the person may take to be gone.
CLOSES_S = 8


def host_of(site):
    parts = urlsplit(site)
    return parts.hostname if parts.scheme == "https" else None


def private(cookie):
    """One that a browser sends to its own address alone, only with https, and never shows to a script."""
    return bool(cookie.get("httpOnly") and cookie.get("secure") and cookie["name"]
                and not cookie["domain"].startswith(".") and not cookie.get("partitionKey"))


def goes(cookie, host):
    """Whether a browser sends it to this address."""
    domain = cookie["domain"].lower()
    return f".{host}".endswith(domain) if domain.startswith(".") else domain == host


def put(client, one):
    """Before the first page, once all that leaves is held: its site knows this browser again."""
    if not host_of(one["site"]):
        return
    for cookie in one["cookies"]:
        # One that this browser does not take is one the site has to give again.
        with contextlib.suppress(RuntimeError):
            client.call("Storage.setCookies", {"cookies": [dict(cookie, url=one["site"] + "/", secure=True, httpOnly=True)]})


def take(client, sites):
    """The cookies of these sites. One that has more than is kept is left out, and starts anew the next time."""
    there, found, total = client.call("Storage.getCookies")["cookies"], [], 0
    for site in sites:
        host = host_of(site)
        mine = [dict({key: cookie[key] for key in ("name", "value", "path")},
                     **(dict(sameSite=cookie["sameSite"]) if cookie.get("sameSite") else {}),
                     **({} if cookie.get("session") or cookie["expires"] <= 0 else dict(expires=cookie["expires"])))
                for cookie in there if host and private(cookie) and cookie["domain"].lower() == host]
        size = len(json.dumps(mine))
        # A value that no text could go without is one that nobody can hide: the whole site starts anew.
        if any(cookie["value"] and not telling(cookie["value"]) for cookie in mine):
            continue
        if host and size <= MOST_SITE and total + size <= MOST_ALL and len(mine) <= 200:
            total += size
            found.append(dict(site=site, cookies=mine))
    return found


def only(browser, url):
    """The person gave the browser back. Close all that they left, unread, and leave only the cookies that go to this
    one site. False when something of theirs may still be there: then nothing of Pilot comes near it."""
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
            host, site = urlsplit(url).hostname, url.partition("?")[0]
            theirs = [one for one in client.call("Storage.getCookies")["cookies"] if goes(one, host) and not one.get("partitionKey")]
            client.call("Storage.clearCookies")
            for one in theirs:
                given = {key: one[key] for key in ("name", "value", "path", "secure", "httpOnly", "sameSite") if key in one}
                given.update(dict(domain=one["domain"]) if one["domain"].startswith(".") else dict(url=site))
                given.update({} if one.get("session") or one["expires"] <= 0 else dict(expires=one["expires"]))
                # One that this browser does not take back is one the site has to give again.
                with contextlib.suppress(RuntimeError):
                    client.call("Storage.setCookies", {"cookies": [given]})
        # What they downloaded is theirs, and the bot never gets it.
        for one in downloads().iterdir() if downloads().is_dir() else ():
            shutil.rmtree(one) if one.is_dir() and not one.is_symlink() else one.unlink()
        return True
    except Exception:  # noqa: BLE001 - whatever it was, nobody knows what is still there.
        return False


# What a seal, a picture or a name of ours holds is no text of the page.
NOT_TEXT = {"frame", "seal", "pin", "reopen", "revision", "hash", "site", "error"}


def telling(value):
    """Long enough to be how somebody is known, and not simply a word of the page."""
    return len(value) >= 8 and not (len(value) < 16 and value.isalpha())


def given(headers):
    """The values in this answer that a site means for the browser alone."""
    said = "\n".join(text for name, text in headers.items() if name.lower() == "set-cookie").split("\n")
    return {line.partition(";")[0].partition("=")[2].strip().strip('"') for line in said if re.search(r";\s*httponly\s*(;|$)", line, re.I)}


def now(client):
    """Those that the browser has at this moment."""
    return {cookie["value"] for cookie in client.call("Storage.getCookies")["cookies"] if cookie.get("httpOnly")}


def written(values):
    """How a text may say them, the longest first."""
    return sorted({form for value in values for form in (value, unquote(value), quote(value, safe="")) if telling(form)}, key=len, reverse=True)


def code(value):
    """Too short to look for inside a word, but no word or number of a page either."""
    return 5 <= len(value) < 8 and any(one.isalpha() for one in value) and any(one.isdigit() for one in value)


def hidden(client, reply, known):
    """What a step tells, without any cookie that a site meant for the browser alone. A page may still say it, also one
    that has another value by now: `known` has those of the whole job, and gets the ones of this moment."""
    known |= now(client)
    forms, codes = written(known), "|".join(re.escape(value) for value in sorted(known) if code(value))

    def clean(told, key=None):
        if isinstance(told, str):
            if key in NOT_TEXT:
                return told
            for form in forms:
                told = told.replace(form, "•••")
                # A text that was cut may end with the beginning of one.
                cut = next((n for n in range(min(len(form), len(told)), 7, -1) if told.endswith(form[:n])), 0)
                told = told[:len(told) - cut] + "•••" if cut else told
            return re.sub(rf"(?<!\w)(?:{codes})(?!\w)", "•••", told) if codes else told
        if isinstance(told, dict):
            return {name: clean(one, name) for name, one in told.items()}
        return [clean(one, key) for one in told] if isinstance(told, list) else told

    return clean(reply) if forms or codes else reply


def downloads():
    return Path(os.environ.get("HOME") or "/nonexistent") / "Downloads"


def arriving(folder):
    """The browser gives a file its own name only once all of it is there."""
    return [one for one in folder.iterdir() if one.name.endswith(".crdownload") or one.name.startswith(".org.chromium.")] if folder.is_dir() else []


def named(name, known):
    """What a file is called: nothing of it by which a site knows the browser, however the browser wrote that. What counts
    is the same as in a text, also where only a few letters are left of it without its signs. `known`: None when whoever
    knew that is gone."""
    def plain(text):
        return re.sub(r"[\W_]+", "", text).lower()

    if known is not None and not any(form in name or plain(form) and plain(form) in plain(name) for form in written(known)):
        return name
    return "download" + re.sub(r"[^.a-z0-9]", "", Path(name).suffix.lower())[:6]


def files(browser, folder, known):
    """What the job downloaded, each under a safe name of its own, or why it stays behind."""
    found, late = [], len(arriving(folder))
    entries = sorted((one for one in folder.iterdir() if not one.name.startswith(".")), key=lambda one: one.lstat().st_mtime)
    for one in entries:
        about = one.lstat()
        if one.name.endswith(".crdownload") or not stat.S_ISREG(about.st_mode) or about.st_nlink != 1:
            continue
        name = browser.download_name(named(one.name, known))
        if name != one.name:
            name = browser.free_name(str(folder), name, set())
            one.rename(folder / name)
        why = "large" if about.st_size > MOST_FILE else "many" if sum("why" not in told for told in found) >= MOST_FILES else None
        found.append(dict(name=name, **(dict(why=why) if why else {})))
    # Until it is there, the browser gives it a name of its own.
    return [*found[:2 * MOST_FILES - 1], *([dict(name="download", why="unfinished")] if late else [])]


def leave(browser, args, reply):
    """At a sure end: close every page, take what is kept, and end the browser. Nothing of it runs after this."""
    ended, known = reply.get("ended") or {}, reply.pop("known", None)
    if not (ended.get("sure") or ended.get("none")):
        return reply
    known = set() if ended.get("none") else known if known is None else set(known)
    until, folder, wants = time.monotonic() + ENDS_S, downloads(), bool(args.get("files"))
    kept, found, over = None, [], False
    # Whatever goes wrong here changes nothing of how the job ended.
    with contextlib.suppress(Exception), contextlib.closing(page_secrets.connect(browser.cdp_port())) as client:
        process = own_process(client)
        there, known = set(tabs(client)), known if known is None else known | now(client)
        if close_tabs(client, there, 3) == there and args.get("keep"):
            kept = take(client, args["keep"])
        waits = min(until, time.monotonic() + ARRIVES_S)
        while wants and arriving(folder) and time.monotonic() < waits:
            time.sleep(0.05)
        over = shut(client, process, until)
        if wants and over and folder.is_dir():
            found = files(browser, folder, known)
    if wants and not over and folder.is_dir() and any(folder.iterdir()):
        # As long as the browser may still write, nobody can say that a file is whole.
        found = [dict(name="download", why="unfinished")]
    # Of a browser that may still be there nobody can say what it does with them.
    ended.update(**(dict(kept=kept) if kept is not None and over else {}), **(dict(files=found) if found else {}))
    return reply


def runs(process):
    """Whether this computer still has it. One that only waits to be counted writes nothing any more."""
    try:
        os.kill(process, 0)
    except ProcessLookupError:
        return False
    with contextlib.suppress(OSError):
        return Path(f"/proc/{process}/stat").read_text().rpartition(")")[2].split()[0] != "Z"
    return True


def shut(client, process, until):
    """Whether the browser is surely gone: no answer is no proof of it."""
    with contextlib.suppress(Exception):
        client.call("Browser.close")
    while runs(process):
        if time.monotonic() >= until:
            return False
        time.sleep(0.05)
    return True
