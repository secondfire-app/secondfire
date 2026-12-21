"""Run in the offline test image on its own Xvfb desktop. The only origin is the local fixture."""
import functools
import http.server
import json
import os
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi

HERE = Path(__file__).parent
PAGE = Path("/opt/secondfire-freefall/page-browser")
BROWSER = PAGE.resolve().with_name(PAGE.resolve().name.removesuffix("-page-browser") + "-browser")
sys.path.insert(0, str(Path(PAGE).resolve().parent))
sys.path.insert(0, "/usr/local/lib/rakazo")
import page_secrets
sys.path.insert(0, "/opt/secondfire-freefall")
from input_guard import input_guard

PORT = 9222
TITLE = "Apri scheda D14"
COMPANY = "Officina Luna"


def page(command, answer="go", **request):
    """Freefall runs as the supervisor runs it: each click waits for this test's answer."""
    gated = command == "freefall"
    env = {**os.environ, "RAKAZO_BROWSER_ARGS_STDIN": "1"}
    if not gated:
        env["RAKAZO_BROWSER_WATCH_STDIN"] = "1"
    process = subprocess.Popen(
        [PAGE, "freefall-gated" if gated else command], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.PIPE if gated else None, env=env, text=True,
    )

    def supervise():
        for line in process.stderr:
            if line.strip() == "SECONDFIRE-FREEFALL-PRESS":
                process.stdin.write(answer + "\n")
                process.stdin.flush()

    try:
        process.stdin.write(json.dumps(dict(command=command, **request)) + "\n")
        process.stdin.flush()
        if gated:
            threading.Thread(target=supervise, daemon=True).start()
        result = json.loads(process.stdout.readline())
        assert process.wait(timeout=5) == 0
        return result
    finally:
        if process.poll() is None:
            process.kill()
        process.stdin.close()
        process.stdout.close()


def until(read, timeout=20):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        try:
            value = read()
            if value:
                return value
        except (OSError, KeyError, ValueError):
            pass
        time.sleep(0.1)
    raise RuntimeError("Fixture not ready")


def target():
    with urllib.request.urlopen(f"http://localhost:{PORT}/json/list", timeout=1) as tabs:
        return next((t["id"] for t in json.load(tabs) if t.get("url") == url), None)


def evaluate(expression):
    result = client.call("Runtime.evaluate", {"expression": expression, "returnByValue": True},
                         session_id=session)
    return page_secrets.page_value(result)


def button_accessible():
    # Bound the walk. The container has no other applications with user content.
    queue = [Atspi.get_desktop(0)]
    for node in queue:
        if len(queue) > 4000:
            return False
        if node.get_name() == TITLE and node.get_role() == Atspi.Role.PUSH_BUTTON:
            return True
        queue.extend(node.get_child_at_index(i) for i in range(node.get_child_count()))
    return False


def prepare(title=TITLE):
    evaluate("location.reload()")
    until(lambda: evaluate("document.readyState === 'complete' && document.hasFocus() && window.presses === 0"))
    if title != TITLE:
        evaluate("document.querySelector('button').textContent = " + json.dumps(title))
    snapshot = page("snapshot")
    assert snapshot["ok"] and snapshot["url"] == url, snapshot
    (button,) = snapshot["elements"]
    assert button["topLevel"] and button["role"] == "button" and button["name"] == title
    args = dict(ref=button["ref"], site=site, company=COMPANY, label=title)
    result = page("freefall", permission="preview", **args)
    assert result["ok"] and evaluate("window.presses") == 0, result
    proposal = result["proposal"]
    assert proposal["record"] == "D14" and set(proposal) == {"fingerprint", "record", "verdict"}
    return dict(**args, permission="once", proposal=dict(**proposal, expiresAt=int(time.time()*1000)+55000))


def stopped(args, count=0):
    outcome = page("freefall", **args)
    assert not outcome["ok"] and outcome["stopped"] and "fallback" not in outcome, outcome
    assert evaluate("window.presses") == count
    return outcome


def exercise():
    args = prepare()
    assert args["proposal"]["verdict"] == "allow"
    assert page("freefall", answer="stop", **args)["stopped"]
    assert evaluate("window.presses") == 0
    print("no click without the supervisor's go", flush=True)
    args = prepare()
    assert page("freefall", **args) == dict(ok=True, completed=1, verified=True)
    assert evaluate("window.presses") == 1
    stopped(args, 1)
    print("verified opening, duplicate stopped", flush=True)

    args = prepare()
    assert page("freefall", **{**args, "permission": "grant"})["verified"]
    assert evaluate("window.presses") == 1
    print("scoped grant", flush=True)

    args = prepare("Apri pagamento")
    assert args["proposal"]["verdict"] == "confirm"
    stopped({**args, "permission": "grant"})
    args = prepare("Apri pagamento")
    assert page("freefall", **args)["verified"] and evaluate("window.presses") == 1
    print("mandatory Freefall confirmation cannot be replaced with a grant", flush=True)

    args = prepare()
    evaluate("document.querySelector('main').dataset.secondfireCompany='Officina Sole'; document.querySelector('h1').innerText='Officina Sole'")
    stopped(args)
    evaluate("document.querySelector('main').dataset.secondfireCompany='Officina Luna'; document.querySelector('h1').innerText='Officina Luna'")
    stopped(args)
    print("other company, including switch back", flush=True)

    args = prepare()
    other = client.call("Target.createTarget", {"url": "about:blank"})["targetId"]
    until(lambda: evaluate("document.visibilityState === 'hidden'"))
    client.call("Target.activateTarget", {"targetId": tab})
    until(lambda: evaluate("document.hasFocus()"))
    stopped(args)
    client.call("Target.closeTarget", {"targetId": other})
    print("tab switch invalidates even after return", flush=True)

    for name, change in (
        ("record", "document.querySelector('button').dataset.secondfireDocument='D15'"),
        ("replacement", "document.querySelector('button').replaceWith(document.querySelector('button').cloneNode(true))"),
        ("location", "history.pushState(null,'','?other')"),
        ("secret", "document.querySelector('main').appendChild(document.createElement('input')).type='password'"),
    ):
        args = prepare()
        evaluate(change)
        stopped(args)
        print(name, "stopped", flush=True)
        if name == "location":
            evaluate("history.replaceState(null,'','/record.html')")

    args = prepare()
    with input_guard() as check:
        subprocess.run(["xdotool", "key", "Escape", "Escape"], check=True)
        try:
            check(0)
        except ValueError:
            pass
        else:
            raise AssertionError("XInput2 did not interrupt the gesture")
    stopped(args)
    print("double Escape interrupted on XInput2", flush=True)
    args = prepare()
    subprocess.run(["xdotool", "mousemove_relative", "--", "2", "0"], check=True)
    stopped(args)
    print("display used between sessions without a key or click", flush=True)
    args = prepare()
    args["proposal"]["expiresAt"] = 1
    stopped(args)
    args = prepare()
    stopped({**args, "site": site + "0"})
    print("expired and wrong origin", flush=True)
    args = prepare()
    evaluate("document.querySelector('button').style.marginTop = '3000px'")
    preview = {k: v for k, v in args.items() if k != "proposal"}
    stopped({**preview, "permission": "preview"})
    assert evaluate("scrollY") == 0
    print("offscreen control refused without scrolling", flush=True)
    args = prepare()
    evaluate("document.querySelector('button').addEventListener('click',()=>{document.querySelector('h2').style.marginTop='3000px'})")
    assert stopped(args, 1)["uncertain"]
    print("offscreen result is not proof of success", flush=True)
    args = prepare()
    evaluate("document.querySelector('button').onclick=()=>{window.presses++}")
    assert stopped(args, 1)["uncertain"]
    stopped(args, 1)
    print("uncertain outcome, no retry", flush=True)


with http.server.ThreadingHTTPServer(("localhost", 0), functools.partial(
    http.server.SimpleHTTPRequestHandler, directory=HERE,
)) as server:
    site = f"http://localhost:{server.server_port}"
    url = site + "/record.html"
    threading.Thread(target=server.serve_forever, daemon=True).start()
    subprocess.run(["xinput", "--version"], check=True)
    for prop in ("IsEnabled", "ScreenReaderEnabled"):
        subprocess.run(["dbus-send", "--session", "--print-reply", "--dest=org.a11y.Bus",
                        "/org/a11y/bus", "org.freedesktop.DBus.Properties.Set",
                        "string:org.a11y.Status", "string:" + prop, "variant:boolean:true"],
                       check=True, stdout=subprocess.DEVNULL)
    browser = subprocess.Popen([BROWSER, "--force-renderer-accessibility=complete", url],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        tab = until(target)
        client = page_secrets.connect(PORT)
        try:
            session = page_secrets.attach(client, tab)
            until(lambda: evaluate("document.hasFocus() && document.readyState === 'complete'"))
            print("AT-SPI button", until(button_accessible), flush=True)
            exercise()
        finally:
            client.close()
    finally:
        browser.terminate()
        server.shutdown()
