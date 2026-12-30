"""What outlives the browser of a job, which starts empty and goes away: the cookies by which a site knows that the
saved login signed in there, and the files the job downloaded. Neither is written anywhere else on this computer. The
browser that a person had to themselves leaves only what the next one of the same job needs to be signed in.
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

# The most one site may have, and all of them: an answer to the server has a limit of its own.
MOST_SITE, MOST_ALL = 150_000, 350_000
MOST_FILE, MOST_FILES = 25 << 20, 10
# How long all of it may take, and a file that is still on its way.
ENDS_S, ARRIVES_S = 12, 8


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


def sent(cookie, url):
    """Whether a browser sends it to this very page: as `goes`, and only at its path or below it."""
    parts, path = urlsplit(url), cookie["path"]
    at = parts.path or "/"
    return goes(cookie, parts.hostname) and (at == path or at.startswith(path if path.endswith("/") else f"{path}/"))


def ruled(cookie):
    """It is new again in the next browser, and there a form of another site takes a new one along for two minutes when
    nothing is said of other sites. `Lax` is how it was treated until now. What was kept by an earlier version may say
    nothing either."""
    return dict(cookie, sameSite=cookie.get("sameSite") or "Lax")


def bare(cookie):
    """What is said of a cookie wherever it goes."""
    return dict({key: cookie[key] for key in ("name", "value", "path")}, sameSite=ruled(cookie)["sameSite"],
                **({} if cookie.get("session") or cookie["expires"] <= 0 else dict(expires=cookie["expires"])))


def put(client, one):
    """Before the first page, once all that leaves is held: its site knows this browser again."""
    if not host_of(one["site"]):
        return
    for cookie in one["cookies"]:
        # One that this browser does not take is one the site has to give again.
        with contextlib.suppress(RuntimeError):
            client.call("Storage.setCookies", {"cookies": [dict(ruled(cookie), url=one["site"] + "/", secure=True, httpOnly=True)]})


def take(client, sites):
    """The cookies of these sites. One that has more than is kept is left out, and starts anew the next time."""
    there, found, total = client.call("Storage.getCookies")["cookies"], [], 0
    for site in sites:
        host = host_of(site)
        mine = [bare(cookie) for cookie in there if host and private(cookie) and cookie["domain"].lower() == host]
        size = len(json.dumps(mine))
        # A value that no text could go without is one that nobody can hide: the whole site starts anew.
        if any(cookie["value"] and not telling(cookie["value"]) for cookie in mine):
            continue
        if host and size <= MOST_SITE and total + size <= MOST_ALL and len(mine) <= 200:
            total += size
            found.append(dict(site=site, cookies=mine))
    return found


def passes(client, url):
    """What this browser, which its person had to themselves, would send to that very page. It goes to the next computer of
    the same job, and is written nowhere. One that a script may read, or that no text could go without, stays behind: the
    page could say it, and nobody could hide that from the bot. More than one site may have is nothing: then nobody is
    signed in there."""
    found = [dict(bare(one), secure=one["secure"], httpOnly=one["httpOnly"], **(dict(domain=one["domain"]) if one["domain"].startswith(".") else {}))
             for one in client.call("Storage.getCookies")["cookies"]
             if one["name"] and one["httpOnly"] and (not one["value"] or telling(one["value"])) and sent(one, url) and not one.get("partitionKey")]
    return found if len(found) <= 200 and len(json.dumps(found)) <= MOST_SITE else []


def hand(client, url, cookies):
    """As `put`, for what the browser of the person passed on."""
    for one in map(ruled, cookies):
        # One that this browser does not take is one the site has to give again.
        with contextlib.suppress(RuntimeError):
            client.call("Storage.setCookies", {"cookies": [one if "domain" in one else dict(one, url=url.partition("?")[0])]})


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
    """Too short to look for inside a word, but no word or number of a page either: five to seven signs, with a letter and
    a digit among them."""
    return 5 <= len(value) < 8 and any(one.isalpha() for one in value) and any(one.isdigit() for one in value)


def signs(values):
    """How a text, an address or the name of a file may say those, the longest first. Each sign that is no letter or digit
    counts as it is, as an address writes it and as the browser does in a name."""
    def sign(one):
        return one if one.isalnum() else f"(?:{re.escape(one)}|{re.escape(quote(one, safe=''))}|_)"

    short = {form for value in values for form in (value, unquote(value)) if code(form)}
    return ["".join(map(sign, one)) for one in sorted(short, key=len, reverse=True)]


def coded(values):
    """Finds those where no letter or digit goes on with them, whether in large or small letters."""
    short = signs(values)
    # What an address writes with three signs can end with a letter or a digit, and goes on with nothing.
    return short and re.compile(rf"(?:(?<![^\W_])|(?<=%[0-9A-F][0-9A-F]))(?:{'|'.join(short)})(?![^\W_])", re.I)


def said(words, known):
    """Those that a page writes, as it writes them: letters may be large or small. No other one is ever told to it."""
    forms, codes = anyhow(written(known)), coded(known)
    return sorted({one.group() for form in (forms, codes) if form for one in form.finditer(words)})


def styled(client, session, known):
    """Whether any of them may be on the page with something in it that a style adds. Chromium itself says what it draws as
    text: words that only a style adds are in no text of the page, so nothing could cover them. In doubt it is: what stands
    beside them may be far from them on the screen, so nothing around a short one counts as a part of it."""
    forms = [*map(re.escape, written(known)), *signs(known)]
    if not forms:
        return False
    # Also those that begin inside another one.
    any_of_them = re.compile(f"(?=({'|'.join(forms)}))", re.I)
    told = client.call("DOMSnapshot.captureSnapshot", {"computedStyles": []}, session_id=session)
    strings = told["strings"]
    for one in told["documents"]:
        kinds, drawn, above = one["nodes"]["pseudoType"], one["layout"], one["nodes"]["parentIndex"]
        kinds = {node: strings[kind] for node, kind in zip(kinds["index"], kinds["value"])}
        # The first letter of a text is one of its own, drawn in another way.
        added = {node for node, kind in kinds.items() if kind != "first-letter"}
        last = list(range(len(above)))
        for node in range(len(above) - 1, 0, -1):
            last[above[node]] = max(last[above[node]], last[node])

        def place(one):
            # Chromium tells them as they begin, and what comes after an element right with it.
            node = one[0]
            return (last[above[node]], 1, -above[node]) if kinds.get(node) == "after" else (node, 0, 0)

        texts = sorted(((node, strings[text]) for node, text in zip(drawn["nodeIndex"], drawn["text"]) if text >= 0), key=place)
        # Each sign that is drawn, and whether only a style adds it.
        whole, of_style = "".join(text for _, text in texts), [node in added for node, text in texts for _ in text]
        if any(any(of_style[slice(*found.span(1))]) for found in any_of_them.finditer(whole)):
            return True
    return False


def anyhow(forms):
    """Finds any of them, whether in large or small letters, as a style may show them."""
    return forms and re.compile("|".join(map(re.escape, forms)), re.I)


def hidden(client, reply, known):
    """What a step tells, without any cookie that a site meant for the browser alone. A page may still say it, also one
    that has another value by now: `known` has those of the whole job, and gets the ones of this moment."""
    known |= now(client)
    forms, codes = written(known), coded(known)
    whole = anyhow(forms)

    def clean(told, key=None):
        if isinstance(told, str):
            if key in NOT_TEXT:
                return told
            told = whole.sub("•••", told) if whole else told
            for form in forms:
                # A text that was cut may end with the beginning of one.
                cut = next((n for n in range(min(len(form), len(told)), 7, -1) if told[-n:].lower() == form[:n].lower()), 0)
                told = told[:len(told) - cut] + "•••" if cut else told
            return codes.sub("•••", told) if codes else told
        if isinstance(told, dict):
            return {name: clean(one, name) for name, one in told.items()}
        return [clean(one, key) for one in told] if isinstance(told, list) else told

    return clean(reply) if forms or codes else reply


def limit_report(page, args):
    """Cut only after hiding whole cookies, including ones across either edge of the gap.
    The wire counts UTF-16 units. Drop a split surrogate on either side."""
    text = page["text"].encode("utf-16-le", "replace")
    extended = args.get("longReport") and args.get("cut")
    limit = 2 * (48_000 if extended else 12_000)
    if len(text) <= limit:
        return
    if not extended:
        page["text"] = text[:limit].decode("utf-16-le", "ignore")
        if args.get("cut"):
            page["cut"] = True
        return
    gap = "\n[…]\n"
    half = limit // 2
    head = text[:half - 2 * len(gap)].decode("utf-16-le", "ignore")
    page.update(text=head + gap + text[-half:].decode("utf-16-le", "ignore"), cut=True)


def downloads():
    return Path(os.environ.get("HOME") or "/nonexistent") / "Downloads"


def arriving(folder):
    """The browser gives a file its own name only once all of it is there."""
    return [one for one in folder.iterdir() if one.name.endswith(".crdownload") or one.name.startswith(".org.chromium.")] if folder.is_dir() else []


# How a file may end that has no other name of its own. Whatever else a name ends with may be part of what it tells.
KINDS = set("7z csv doc docx eml epub gif gz htm html ics jpeg jpg json m4a mov mp3 mp4 odp ods odt ogg p7m pdf png ppt pptx rar rtf "
            "svg tar tif tiff txt vcf wav webm webp xls xlsm xlsx xml zip".split())


def named(name, known, safe=str):
    """What a file is called: nothing of it by which a site knows the browser, however the browser wrote that. What counts
    is the same as in a text, also where only a few letters are left of it without its signs, and it counts in the whole
    name, before and after `safe` made it one that a file may have. `known`: None when whoever knew that is gone."""
    def plain(text):
        return re.sub(r"[\W_]+", "", text).lower()

    def tells(name):
        codes = coded(known)
        return any(form in name or plain(form) and plain(form) in plain(name) for form in written(known)) or codes and codes.search(name)

    whole = safe(name)
    if known is not None and not tells(name) and not tells(whole):
        return whole
    kind = Path(whole).suffix.lower()
    return "download" + (kind if kind[1:] in KINDS else "")


def files(browser, folder, known):
    """What the job downloaded, each under a safe name of its own, or why it stays behind."""
    found, late = [], len(arriving(folder))
    entries = sorted((one for one in folder.iterdir() if not one.name.startswith(".")), key=lambda one: one.lstat().st_mtime)
    for one in entries:
        about = one.lstat()
        if one.name.endswith(".crdownload") or not stat.S_ISREG(about.st_mode) or about.st_nlink != 1:
            continue
        name = named(one.name, known, browser.download_name)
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
    kept, theirs, found, over = None, None, [], False
    # Whatever goes wrong here changes nothing of how the job ended.
    with contextlib.suppress(Exception), contextlib.closing(page_secrets.connect(browser.cdp_port())) as client:
        process = own_process(client)
        there, known = set(tabs(client)), known if known is None else known | now(client)
        if close_tabs(client, there, 3) == there:
            kept = take(client, args["keep"]) if args.get("keep") else None
            theirs = passes(client, args["theirs"]) if args.get("theirs") else None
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
    ended.update(**{name: one for name, one in dict(kept=kept, theirs=theirs).items() if one is not None and over},
                 **(dict(files=found) if found else {}))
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
