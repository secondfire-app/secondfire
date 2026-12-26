"""What was stopped leaves whole and once after a yes, and by itself never. On a real Chromium."""
import json
import re
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from test_pilot import HEAD
from test_pilot_send import SendTest

# Found by what those load.
import pilot_gate  # noqa: E402
import pilot_page  # noqa: E402
import pilot_photo  # noqa: E402

GO = HEAD + "<button id=go type=button>Invia</button>"
SEND = """const send = (path = '/send') => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' },
 body: JSON.stringify({ text: 'ciao', mark: crypto.randomUUID() }) });
const again = () => send('/again').catch(() => setTimeout(again, 300));"""
RETRIES = {
    "timer": SEND + "go.onclick = () => send().catch(again)",
    "leaving": SEND + """go.onclick = () => { send().catch(() => {});
      for (const type of ['pagehide', 'visibilitychange', 'unload']) addEventListener(type, () => navigator.sendBeacon('/again', type)) }""",
    "dialog": SEND + "go.onclick = () => send().catch(() => { alert('Non inviato'); again() })",
    "worker": "const w = new Worker('/worker.js'); go.onclick = () => w.postMessage(1)",
    "shared": SEND + "const w = new SharedWorker('/shared.js'); go.onclick = () => { w.port.postMessage(1); send().catch(() => {}) }",
    "service": SEND + """window.ready = navigator.serviceWorker.register('/service.js').then(() => navigator.serviceWorker.ready).then(() => 1);
      go.onclick = () => send().catch(async () => (await navigator.serviceWorker.ready).sync.register('outbox'))""",
}
PAGES = {
    **{"/" + name: f"{GO}<script>{script}</script>" for name, script in RETRIES.items()},
    "/tab": GO + "<script>go.onclick = () => open('/opened')</script>",
    # Too large to read whose it is.
    "/large": GO + f"<script>{SEND} go.onclick = () => fetch('/send', {{ method: 'POST', body: 'x'.repeat(40e6) }}).catch(() => setTimeout(again, 3000))</script>",
    # It opens its tab a moment later, while Pilot is closing what there was.
    "/lateTab": GO + f"<script>{SEND} go.onclick = () => send().catch(() => setInterval(() => document.title === 'late' && open('/opened', 'late'), 50))</script>",
    "/opened": HEAD + f"<script>{SEND} send().catch(again)</script>",
    "/worker.js": SEND + "onmessage = () => send().catch(again)",
    # What a shared worker sends cannot be held: this one waits until nobody looks any more.
    "/shared.js": SEND + "onconnect = ({ ports: [port] }) => { port.onmessage = () => setTimeout(again, 4000) }",
    "/service.js": SEND + "onsync = (event) => event.waitUntil(again())",
    "/form": HEAD + """<form method=post action=/send enctype=multipart/form-data onsubmit="mark.value = 'n. ' + Math.random()"><label>Testo <input name=a value="è 1"></label>
      <input type=file name=doc id=doc><input type=hidden name=mark id=mark><button id=go>Invia</button></form>""",
    "/pay": HEAD + """<h1>Totale 50 EUR</h1><button id=go type=button>Paga</button><script>go.onclick = () => fetch('/pay?step=3', { method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: 'Bearer q7Zx2mKr9TfL4vWb8NsJ' }, body: JSON.stringify({ order: 18, amount: 5000 }) })</script>""",
    # Before the message, something nobody can read. What did not leave is tried again.
    "/beside": HEAD + f"""<form id=f method=post action=/send/204><label>Testo <input name=text value="Buongiorno Paola"></label><button id=go>Invia</button></form>
      <script>{SEND} f.onsubmit = () => void fetch('/api', {{ method: 'POST', headers: {{ 'content-type': 'application/octet-stream' }},
        body: new Uint8Array([1, 2, 255]) }}).catch(() => setTimeout(again, 3000))</script>""",
    "/passed": HEAD + """<button id=go type=button>Paga</button><script>go.onclick = () => fetch('/to/307', { method: 'POST', body: 'x' })</script>""",
}


# Every gesture there is, on what hears it. The server's own list says whether one is missing.
CONTRACT = Path(__file__).resolve().parents[5] / "packages/contracts/src/computers/secondfire-pilot-page.ts"
HEARS = {"click": "pointerup", "scroll": "wheel", "type": "input", "press": "keydown"}
HEARD = HEAD + f"""<input id=go aria-label=Campo value=abc><script>{SEND} const heard = () => {{ if (window.on) return; window.on = 1;
 fetch('/send', {{ method: 'POST', body: location.search === '?large' ? 'x'.repeat(40e6) : 'ciao' }})
  .catch(() => setTimeout(again, 3000)) }};
 for (const type of ['pointerup', 'wheel', 'keydown', 'input']) addEventListener(type, heard, true)</script>"""


class PhotoTest(SendTest):
    pages = {**PAGES, "/hears": HEARD}

    def test_whatever_the_gesture_a_page_that_was_stopped_is_closed(self):
        listed = CONTRACT.read_text()
        kinds = set(re.findall(r'kind: z\.literal\("(\w+)"\)', listed[listed.index("PilotGestureSchema = "):listed.index("export type PilotGesture ")]))
        keys = re.findall(r'"([^"]+)"', listed[listed.index("const PilotKey = "):listed.index("export const PilotGestureSchema")])
        self.assertEqual((kinds, sorted(keys)), (HEARS.keys(), sorted(pilot_page.KEYS)))
        for page in ("/hears", "/hears?large"):
            for kind in [*(kinds - {"press"}), *(keys if page == "/hears" else ["down"])]:
                with self.subTest((page, kind)):
                    self.look(page)
                    self.lab.js("void go.focus()")
                    view, at = self.capture(), self.click("#go")
                    gesture = {"click": at, "scroll": dict(at, kind="scroll", dx=0, dy=200), "type": dict(kind="type", text="a")}.get(
                        kind, dict(kind="press", key=kind))
                    self.lab.posts.clear()
                    found = self.act(gesture, self.check(gesture, view), view)
                    self.assertEqual(self.lab.browser.front_tab(self.lab.port)[1], "about:blank", found)
                    self.assertEqual((found.get("done"), found.get("closed")), ("held", True), found)
        time.sleep(3.5)
        self.assertEqual(self.lab.posts, [])

    def test_what_else_a_page_tries_beside_the_message_closes_it_too(self):
        """The message leaves, and the page is opened again as anybody would: what it wanted to repeat is gone."""
        self.look("/beside")
        self.lab.posts.clear()
        self.gesture = self.click("#go")
        found, _ = self.say_yes(self.check(self.gesture, pin=True))
        time.sleep(3.5)
        self.assertEqual((found.get("done"), found.get("sent"), found.get("closed"), found.get("aside"), [path for path, _ in self.lab.posts]),
                         ("done", True, True, [self.lab.site], ["/send/204"]), found)
        self.assertEqual(self.lab.browser.front_tab(self.lab.port)[1], self.lab.site + "/beside")

    def press(self, path):
        self.lab.show(path)
        self.lab.js("window.ready")
        self.lab.posts.clear()
        self.gesture = self.click("#go")
        self.first = self.check(self.gesture, pin=True)
        return self.say_yes(self.first)

    def test_a_page_that_was_stopped_never_tries_again(self):
        for name in RETRIES:
            with self.subTest(name):
                found, left = self.press("/" + name)
                self.stopped(found, left)
                time.sleep(4)
                self.assertEqual(self.lab.posts, [])
                self.assertEqual(self.lab.browser.front_tab(self.lab.port)[1], "about:blank")
        # The same when nobody knows what came of it, also without a yes.
        self.lab.show("/timer")
        view, self.gesture = self.capture(), self.click("#go")
        with patch.object(pilot_gate.Gate, "slipped", lambda _: True):
            found = self.act(self.gesture, self.check(self.gesture, view), view)
        time.sleep(2)
        self.assertEqual((found.get("done"), self.lab.posts), ("part", []), found)
        # Nor does the browser wake a service worker for it later.
        self.lab.show("/timer")
        self.assertEqual(self.lab.js("navigator.serviceWorker.getRegistrations().then((all) => all.length)"), 0)

    def test_a_page_that_sent_too_much_to_be_read_never_tries_again(self):
        self.lab.show("/large")
        self.lab.posts.clear()
        view, self.gesture = self.capture(), self.click("#go")
        found = self.act(self.gesture, self.check(self.gesture, view), view)
        time.sleep(5)
        self.assertEqual((found.get("done"), found.get("closed"), self.lab.posts), ("held", True, []), found)

    def test_a_page_opens_no_tab_while_it_is_closed(self):
        """Neither while Pilot closes what the press opened, nor while it closes the page itself."""
        close_opened = pilot_gate.Gate.close_opened

        def slowly(gate):
            closed = close_opened(gate)
            self.lab.js("void (document.title = 'late')")
            time.sleep(0.5)
            return closed

        self.addCleanup(self.lab.close_other_tabs)
        with patch.object(pilot_gate.Gate, "close_opened", slowly):
            self.stopped(*self.press("/lateTab"))
        time.sleep(1)
        tabs = self.lab.client.call("Target.getTargets", {"filter": [{"type": "page"}]})["targetInfos"]
        self.assertEqual(([one["url"] for one in tabs], self.lab.posts), (["about:blank"], []))

    def test_a_photo_leaves_as_it_was_and_once(self):
        found, left = self.press("/timer")
        self.stopped(found, left)
        address, text, mark = found["photo"]["adds"]
        self.assertEqual((address["value"], text["value"]), ("/send", "ciao"))
        found, left = self.say_yes_to(photo := found["photo"])
        self.assertEqual((found.get("done"), found.get("sent"), self.lab.posts), (
            "done", True, [("/send", json.dumps(dict(text="ciao", mark=mark["value"]), separators=(",", ":")))]), found)
        # There is none left for a second time.
        found, left = self.say_yes_to(photo)
        self.assertEqual((found.get("error"), left), ("freefall_page_changed", ["/send"]), found)

    def test_a_form_with_a_file_leaves_whole(self):
        self.lab.show("/form")
        self.lab.js("""void (() => { const data = new DataTransfer();
          data.items.add(new File(['corpo'], 'fattura.txt', { type: 'text/plain' })); doc.files = data.files })()""")
        self.lab.posts.clear()
        self.gesture = self.click("#go")
        found, left = self.say_yes(self.check(self.gesture, pin=True))
        self.stopped(found, left)
        (mark,) = found["photo"]["adds"]
        self.assertEqual(mark["name"], "mark")
        found, left = self.say_yes_to(found["photo"])
        self.assertEqual((found.get("done"), left), ("done", ["/send"]), found)
        for said in ("è 1", 'filename="fattura.txt"', "\r\n\r\ncorpo\r\n", mark["value"]):
            self.assertIn(said, self.lab.posts[0][1])

    def test_a_button_without_fields_shows_what_it_sends(self):
        found, left = self.press("/pay")
        self.assertNotIn("draft", self.first)
        self.stopped(found, left)
        self.assertEqual(found["photo"]["draft"]["fields"], [])
        self.assertEqual(found["photo"]["adds"], [
            dict(name="", value="PUT /pay", what="address"), dict(name="step", value="3"),
            dict(name="authorization", value="", what="access", length=27), dict(name="order", value="18"), dict(name="amount", value="5000")])
        self.assertNotIn("q7Zx2mKr9TfL4vWb8NsJ", repr(found))
        found, left = self.say_yes_to(found["photo"])
        self.assertEqual((found.get("done"), self.lab.posts), ("done", [("/pay?step=3", '{"order":18,"amount":5000}')]), found)

    def test_a_photo_that_may_not_leave_any_more(self):
        """Another account, a page in front, a changed photo, the end of the ten minutes, one the bot wrote itself."""
        def account(_):
            self.lab.join()
            self.lab.client.call("Network.setCookie", dict(name="session", value="altro", url=self.lab.site), session_id=self.lab.session)

        def written(photo):
            (pilot_photo.FOLDER / photo["name"]).write_bytes(b"{}")

        def late(photo):
            photo["expiresAt"] = 1
        for change in (account, lambda _: self.lab.show("/timer"), written, late, lambda photo: photo.update(key="0" * 64)):
            with self.subTest(change):
                found, _ = self.press("/timer")
                change(found["photo"])
                more = dict(expiresAt=1) if "expiresAt" in found["photo"] else {}
                found, left = self.say_yes_to(found["photo"], **more)
                self.assertEqual((found["ok"], left), (False, []), found)
                self.assertEqual(list(pilot_photo.FOLDER.iterdir()), [])

    def test_a_photo_says_nothing_to_whoever_finds_it(self):
        found, _ = self.press("/timer")
        (kept,) = pilot_photo.FOLDER.iterdir()
        self.assertEqual((kept.stat().st_mode & 0o777, pilot_photo.FOLDER.stat().st_mode & 0o777), (0o600, 0o700))
        self.assertFalse(re.search(rb"ciao|send|localhost", kept.read_bytes()))
        pilot_photo.Photo(dict(body="")).keep(time.time() * 1000)
        self.assertFalse(kept.exists())
        time.sleep(2.5)
        self.assertEqual(list(pilot_photo.FOLDER.iterdir()), [])

    def test_without_room_for_a_photo_nobody_is_asked(self):
        """The bot itself can be in the way there."""
        self.look("/timer")
        place = pilot_photo.FOLDER
        if place.exists():
            place.rename(place.with_name("before"))
        place.write_text("")
        try:
            found, left = self.press("/timer")
        finally:
            place.unlink()
        self.assertEqual((found.get("done"), found.get("closed"), found.get("photo"), left), ("held", True, None, []), found)

    def test_a_site_that_passes_the_photo_on_gets_it_once(self):
        self.lab.says["/to/307"] = dict(Location="/landed")
        found, _ = self.press("/passed")
        found, left = self.say_yes_to(found["photo"])
        self.assertEqual((found.get("done"), left), ("part", ["/to/307"]), found)

    def test_a_stop_in_the_middle_refuses_what_is_on_hold(self):
        """Chromium lets a held request go as soon as nobody holds it any more."""
        heard = pilot_gate.Gate.hear

        def hear(gate, method, params, session):
            heard(gate, method, params, session)
            if method == "Fetch.requestPaused" and params["request"]["method"] == "POST":
                pilot_gate.STOP.set()
        for name in ("timer", "tab"):
            with self.subTest(name):
                self.lab.show("/" + name)
                self.lab.posts.clear()
                self.gesture = self.click("#go")
                target = self.check(self.gesture, pin=True)
                pilot_gate.Gate.hear = hear
                try:
                    found = self.act(self.gesture, target, submits=True)
                finally:
                    pilot_gate.Gate.hear = heard
                    pilot_gate.STOP.clear()
                time.sleep(3)
                self.assertEqual((found["ok"], self.lab.posts), (False, []), found)
                self.assertEqual([tab["url"] for tab in self.lab.browser.page_tabs(self.lab.port)], ["about:blank"])


for name in [name for name in dir(SendTest) if name.startswith("test_") and name not in vars(PhotoTest)]:
    setattr(PhotoTest, name, None)

if __name__ == "__main__":
    unittest.main()
