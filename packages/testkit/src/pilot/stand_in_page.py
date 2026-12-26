"""The page commands of a bot's computer, one after the other: a line of JSON in, a line of JSON out.

A Pilot command runs the very code of the computer. The ordinary page tools are played here in a few
lines, because their helper needs programs only the computer has.
"""
import contextlib
import json
import sys
from pathlib import Path

HELPER = Path(__file__).resolve().parents[4] / "infra/sandboxes/computer/secondfire-freefall"
sys.path[:0] = [str(HELPER / "tests"), str(HELPER), str(HELPER.parent)]

import page_secrets  # noqa: E402
from pilot_lab import Held, load_browser  # noqa: E402

READ = """(() => {
  const found = [...document.querySelectorAll('button,input')].filter((node) => node.checkVisibility());
  window.found = found;
  const name = (node) => (node.labels?.[0]?.textContent ?? node.innerText).trim();
  return JSON.stringify({ url: location.href, title: document.title, tree: document.body.innerText,
    elements: found.map((node, at) => ({ ref: 'e' + at, name: name(node),
      role: node.localName === 'button' ? 'button' : 'textbox' })) });
})()"""
DO = """((ref, text) => {
  const node = window.found[Number(ref.slice(1))];
  if (text === null) return void node.click();
  node.value = text;
  node.dispatchEvent(new Event('input', { bubbles: true }));
})(%s, %s)"""


def ordinary(browser, port, args):
    target, _ = browser.front_tab(port)
    with contextlib.closing(page_secrets.connect(port)) as client:
        session = page_secrets.attach(client, target)

        def js(expression):
            return page_secrets.page_value(client.call("Runtime.evaluate", dict(
                expression=expression, returnByValue=True, awaitPromise=True), session_id=session))

        if args["command"] == "navigate":
            client.call("Page.navigate", {"url": args["url"]}, session_id=session)
        for step in args.get("actions", []):
            js(DO % (json.dumps(step["ref"]), json.dumps(step.get("text"))))
        settled = "new Promise((go) => setTimeout(go, 150))"
        with contextlib.suppress(RuntimeError):
            js(settled)
        js(settled)
        return dict(json.loads(js(READ)), ok=True, completed=len(args.get("actions", [])))


def answered(held, args):
    if args["command"] != "freefall_pilot":
        return ordinary(held.browser, held.port, args)
    if args["op"] == "end":
        return dict(ok=True, ended=held.end() or dict(sure=True))
    return held.does(args)


held = Held(load_browser(), int(sys.argv[1]))
for line in sys.stdin:
    print(json.dumps(answered(held, json.loads(line))), flush=True)
