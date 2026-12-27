"""The request that waits for a yes leaves whole and once, and by itself never. On a real Chromium."""
import contextlib
import json
import re
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

from test_pilot import HEAD
from test_pilot_send import SendTest

# Found by what those load.
import pilot_client  # noqa: E402
import pilot_gate  # noqa: E402
import pilot_guard  # noqa: E402
import pilot_hand  # noqa: E402
import pilot_page  # noqa: E402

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
    # What a person wrote while the site did not answer waits in the browser for a better moment.
    "/outbox": GO + f"""<script>{SEND}
      const mail = async (name) => {{ await (await navigator.serviceWorker.ready).sync.register(name); return 1 }};
      window.ready = navigator.serviceWorker.register('/outbox.js').then(() => navigator.serviceWorker.ready).then(() => 1);
      go.onclick = () => send().catch(() => {{}})</script>""",
    "/outbox.js": "onsync = (event) => event.waitUntil(event.tag === 'old' && !event.lastChance ? fetch('/drop') : fetch('/late', { method: 'POST', body: event.tag }))",
    "/form": HEAD + """<form method=post action=/send enctype=multipart/form-data onsubmit="mark.value = 'n. ' + Math.random()"><label>Testo <input name=a value="è 1"></label>
      <input type=file name=doc id=doc><input type=hidden name=mark id=mark><button id=go>Invia</button></form>""",
    "/pay": HEAD + """<h1>Totale 50 EUR</h1><button id=go type=button>Paga</button><script>go.onclick = () => fetch('/pay?step=3', { method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: 'Bearer q7Zx2mKr9TfL4vWb8NsJ' }, body: JSON.stringify({ order: 18, amount: 5000 }) })</script>""",
    # Before the message, something nobody can read. What did not leave is tried again.
    "/beside": HEAD + f"""<form id=f method=post action=/send/204><label>Testo <input name=text value="Buongiorno Paola"></label><button id=go>Invia</button></form>
      <script>{SEND} f.onsubmit = () => void fetch('/api', {{ method: 'POST', headers: {{ 'content-type': 'application/octet-stream' }},
        body: new Uint8Array([1, 2, 255]) }}).catch(() => setTimeout(again, 3000))</script>""",
    "/passed": HEAD + """<button id=go type=button>Paga</button><script>go.onclick = () => fetch('/to/307', { method: 'POST', body: 'x' })</script>""",
    # It sends one thing more, before or after the first one, and says what came of each.
    "/pair": GO + """<script>window.said = []; const one = (path) => fetch(path, { method: 'POST', body: path }).then(() => said.push(path), () => said.push('no ' + path));
      go.onclick = () => { one('/first'); one('/second') }</script>""",
    # The site has the first request, and only then the page asks for what may be the real one.
    **{f"/then-{way}": GO + f"""<script>const next = () => {{ {then} }};
      go.onclick = () => fetch('/draft', {{ method: 'POST', body: 'bozza' }}).then(next)</script>""" for way, then in {
        "fetch": "fetch('/real', { method: 'POST', body: 'invia' }).catch(() => 0)",
        "form": "const f = document.createElement('form'); f.method = 'post'; f.action = '/real'; document.body.append(f); f.submit()",
        "large": "fetch('/real', { method: 'POST', body: 'x'.repeat(40e6) }).catch(() => 0)",
        "line": "const one = new WebSocket(location.origin.replace('http', 'ws') + '/line'); one.onopen = () => one.send('invia')",
        "call": "window.call = new RTCPeerConnection()",
        # Another site, and nobody can read whether it is of this job.
        "far": "fetch('http://127.0.0.1:' + location.port + '/real', { method: 'POST', mode: 'no-cors', body: new Uint8Array([1, 2, 255]) }).catch(() => 0)",
        }.items()},
    "/gives": GO + """<script>window.stop = new AbortController(); go.onclick = () => fetch('/send', { method: 'POST', body: 'ciao', signal: stop.signal }).catch(() => 0)</script>""",
    # The browser is on its way to the next page while the form waits. This one does something else then.
    "/leaves": HEAD + """<form method=post action=/send onsubmit="mark.value = 1; setTimeout(() => eval(decodeURIComponent(location.search.slice(1))), 3000)">
      <input type=hidden name=mark id=mark><button id=go>Invia</button></form>""",
    # It says something by itself all the time, though nobody pressed anything.
    "/saves": GO + """<script>go.onclick = () => document.title = 'Fatto'; window.no = 0;
      window.save = () => fetch('/save', { method: 'POST', body: 'bozza' }).catch(() => no++)</script>""",
}


# Every gesture there is, on what hears it. The server's own list says whether one is missing.
CONTRACT = Path(__file__).resolve().parents[5] / "packages/contracts/src/computers/secondfire-pilot-page.ts"
HEARS = {"click": "pointerup", "scroll": "wheel", "type": "input", "press": "keydown"}
HEARD = HEAD + f"""<input id=go aria-label=Campo value=abc><script>{SEND} const heard = () => {{ if (window.on) return; window.on = 1;
 fetch('/send', {{ method: 'POST', body: location.search === '?large' ? 'x'.repeat(40e6) : 'ciao' }})
  .catch(() => setTimeout(again, 3000)) }};
 for (const type of ['pointerup', 'wheel', 'keydown', 'input']) addEventListener(type, heard, true)</script>"""


class HandTest(SendTest):
    pages = {**PAGES, "/hears": HEARD}

    def press(self, path):
        """Without a yes: what the page wants to send waits, and is shown."""
        self.look(path)
        self.lab.js("window.ready")
        self.lab.posts.clear()
        view, self.gesture = self.capture(), self.click("#go")
        return self.act(self.gesture, self.check(self.gesture, view), view), self.sent()

    # --------------------------------------------------------------------------------- what stays
    def test_whatever_the_gesture_a_page_that_was_stopped_is_closed_in_the_end(self):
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
                    # Enter would send what the field says, and this page says something else.
                    self.assertEqual((found.get("done"), "hand" in found), ("held", page == "/hears" and kind != "enter"), found)
                    self.closes()
        time.sleep(3.5)
        self.assertEqual(self.lab.posts, [])

    def test_a_page_that_was_stopped_never_tries_again(self):
        """Neither while the job goes on, nor once nobody looks any more."""
        for name in RETRIES:
            with self.subTest(name):
                self.stopped(*self.press("/" + name))
                time.sleep(1)
                self.closes()
                time.sleep(4)
                self.assertEqual(self.lab.posts, [])
        # Nor does the browser wake a service worker for it later.
        self.lab.show("/timer")
        self.assertEqual(self.lab.js("navigator.serviceWorker.getRegistrations().then((all) => all.length)"), 0)

    def test_what_else_a_page_tries_beside_the_message_does_not_leave(self):
        self.look("/beside")
        self.lab.posts.clear()
        self.gesture = self.click("#go")
        found, _ = self.say_yes(self.check(self.gesture, pin=True))
        time.sleep(3.5)
        self.assertEqual((found.get("done"), found.get("sent"), found.get("kept"), found.get("aside"), [path for path, _ in self.lab.posts]),
                         ("done", True, True, [self.lab.site], ["/send/204"]), found)
        self.closes()

    def test_a_page_opens_no_tab_while_it_is_closed(self):
        shut = pilot_gate.Gate.shut

        def slowly(gate, *args):
            # The second time around this page is closed already.
            with contextlib.suppress(RuntimeError):
                self.lab.js("void (document.title = 'late')")
            time.sleep(0.5)
            return shut(gate, *args)

        self.addCleanup(self.lab.close_other_tabs)
        self.stopped(*self.press("/lateTab"))
        # Refused, the page goes on and tries it in another way.
        self.lab.hold.gate.drop("refused")
        with patch.object(pilot_gate.Gate, "shut", slowly):
            self.assertTrue(self.lab.end()["sure"])
        time.sleep(1)
        tabs = self.lab.client.call("Target.getTargets", {"filter": [{"type": "page"}]})["targetInfos"]
        self.assertEqual(({one["url"] for one in tabs}, self.lab.posts), ({"about:blank"}, []))

    def test_a_stop_in_the_middle_refuses_what_is_on_hold(self):
        """Chromium lets a held request go as soon as nobody holds it any more."""
        heard = pilot_gate.Gate.hear

        def hear(gate, method, params, session):
            heard(gate, method, params, session)
            if method == "Fetch.requestPaused" and params["request"]["method"] == "POST":
                pilot_client.STOP.set()
        for name in ("timer", "tab"):
            with self.subTest(name):
                self.look("/" + name)
                self.lab.posts.clear()
                self.gesture = self.click("#go")
                target = self.check(self.gesture, pin=True)
                with patch.object(pilot_gate.Gate, "hear", hear):
                    found = self.act(self.gesture, target, submits=True)
                # The step that was stopped ended the job.
                self.assertTrue((self.lab.end() or self.lab.ended)["sure"])
                time.sleep(3)
                self.assertEqual((found["ok"], self.lab.posts), (False, []), found)
                self.assertEqual({tab["url"] for tab in self.lab.browser.page_tabs(self.lab.port)}, {"about:blank"})
                self.lab.close_other_tabs()

    def test_what_a_page_sends_between_two_gestures_does_not_leave_and_is_told_with_the_next(self):
        self.look("/saves")
        self.assertEqual(self.press_again().get("done"), "done")
        self.lab.posts.clear()
        self.lab.js("save()")
        self.lab.js("new Promise((go) => { const at = setInterval(() => no && go(clearInterval(at)), 10) })")
        found = self.press_again()
        self.assertEqual((found.get("done"), found.get("late"), self.sent()), ("done", [self.lab.site], []), found)
        # It is told once. What comes after the last gesture is told as the job ends.
        self.assertIsNone(self.press_again().get("late"))
        self.lab.js("save()")
        ended = self.lab.end()
        self.assertEqual((ended.get("late"), ended.get("closed"), self.sent()), ([self.lab.site], [self.lab.site], []), ended)

    def press_again(self):
        view, gesture = self.capture(), self.click("#go")
        return self.act(gesture, self.check(gesture, view), view)

    # -------------------------------------------------------------------------------- what leaves
    def test_it_leaves_as_it_was_and_once(self):
        found, left = self.press("/timer")
        self.stopped(found, left)
        address, text, mark = found["hand"]["adds"]
        self.assertEqual((address["value"], text["value"]), ("/send", "ciao"))
        found, left = self.say_yes_to(hand := found["hand"])
        self.assertEqual((found.get("done"), found.get("sent"), self.lab.posts), (
            "done", True, [("/send", json.dumps(dict(text="ciao", mark=mark["value"]), separators=(",", ":")))]), found)
        # There is none left for a second time.
        found, left = self.say_yes_to(hand)
        self.assertEqual((found.get("error"), left), ("freefall_page_changed", ["/send"]), found)
        # Nothing was stopped, so there is nothing to tell. The page goes all the same.
        self.assertEqual(self.lab.end(), dict(sure=True))
        self.empty()

    def empty(self):
        """No page and no script of a site is there any more, only the tab that no page knows."""
        self.assertEqual([one["url"] for one in pilot_guard.there(self.lab.client).values()], ["about:blank"])

    def test_the_first_one_waits_and_the_others_of_the_same_gesture_are_refused(self):
        found, left = self.press("/pair")
        self.assertEqual((found.get("done"), found["hand"]["adds"][0]["value"], found.get("aside"), left, self.lab.js("said")),
                         ("held", "/first", [self.lab.site], [], ["no /second"]), found)
        found, left = self.say_yes_to(found["hand"])
        self.assertEqual((found.get("done"), left, self.lab.js("said")), ("done", ["/first"], ["no /second", "/first"]), found)
        self.closes()

    def test_what_a_page_sends_once_the_message_left_may_be_the_message(self):
        """Found by a review: the first one may only have been the draft."""
        for way in ("fetch", "form", "large", "line", "call", "far"):
            with self.subTest(way):
                found, left = self.press(f"/then-{way}")
                self.stopped(found, left)
                found, left = self.say_yes_to(found["hand"])
                self.assertEqual((found.get("done"), found.get("sent"), found.get("halfway"), found.get("aside"), left, self.lab.said),
                                 ("part", True, True, [self.lab.other if way == "far" else self.lab.site], ["/draft"], []), found)
                self.closes()

    def test_a_form_with_a_file_leaves_whole(self):
        self.look("/form")
        self.lab.js("""void (() => { const data = new DataTransfer();
          data.items.add(new File(['corpo'], 'fattura.txt', { type: 'text/plain' })); doc.files = data.files })()""")
        self.lab.posts.clear()
        self.gesture = self.click("#go")
        found, left = self.say_yes(self.check(self.gesture, pin=True))
        self.stopped(found, left)
        (mark,) = found["hand"]["adds"]
        self.assertEqual(mark["name"], "mark")
        found, left = self.say_yes_to(found["hand"])
        self.assertEqual((found.get("done"), left), ("done", ["/send"]), found)
        for said in ("è 1", 'filename="fattura.txt"', "\r\n\r\ncorpo\r\n", mark["value"]):
            self.assertIn(said, self.lab.posts[0][1])

    def test_a_button_without_fields_shows_what_it_sends(self):
        found, left = self.press("/pay")
        self.stopped(found, left)
        self.assertEqual(found["hand"]["draft"]["fields"], [])
        self.assertEqual(found["hand"]["adds"], [
            dict(name="", value="PUT /pay", what="address"), dict(name="step", value="3"),
            dict(name="authorization", value="", what="access", length=27), dict(name="order", value="18"), dict(name="amount", value="5000")])
        self.assertNotIn("q7Zx2mKr9TfL4vWb8NsJ", repr(found))
        found, left = self.say_yes_to(found["hand"])
        self.assertEqual((found.get("done"), self.lab.posts), ("done", [("/pay?step=3", '{"order":18,"amount":5000}')]), found)

    def test_a_site_that_passes_it_on_gets_it_once(self):
        self.lab.says["/to/307"] = dict(Location="/landed")
        found, _ = self.press("/passed")
        found, left = self.say_yes_to(found["hand"])
        self.assertEqual((found.get("done"), left), ("part", ["/to/307"]), found)

    # --------------------------------------------------------------------- when a yes is not good any more
    def test_a_yes_that_comes_too_late_or_for_another_page_lets_nothing_out(self):
        def account():
            self.lab.client.call("Network.setCookie", dict(name="session", value=str(time.time()), url=self.lab.site), session_id=self.lab.session)

        def gives_up():
            self.lab.js("void stop.abort()")

        def closed():
            self.lab.client.call("Target.createTarget", {"url": self.lab.site + "/gives"})
            time.sleep(0.3)
            self.lab.client.call("Target.closeTarget", {"targetId": self.lab.hold.gate.hand.page.target})

        for change in (account, gives_up, closed, lambda: self.lab.goes("/timer"), lambda: self.lab.js("void (location.hash = 'altrove')"),
                       lambda: self.lab.js("void history.pushState(0, '', '/altrove')"), lambda: self.lab.js("void location.reload()"),
                       # Another step of the same site can have the same address.
                       lambda: self.lab.js("void history.pushState(0, '')")):
            with self.subTest(change):
                found, _ = self.press("/gives")
                change()
                time.sleep(0.3)
                found, left = self.say_yes_to(found["hand"])
                self.assertEqual((found.get("ok"), found.get("uncertain"), left), (False, None, []), found)
                self.assertEqual(self.lab.end().get("unsent"), "moved")
                time.sleep(0.3)
                self.assertEqual(self.lab.posts, [])

    def test_the_same_for_a_form_whose_page_is_about_to_go(self):
        for does in ("", "history.pushState(0, '', '/altrove')", "location.reload()", "location = '/gives'", "stop()"):
            with self.subTest(does):
                self.look("/leaves?" + quote(does, safe=""))
                self.lab.posts.clear()
                self.gesture = self.click("#go")
                found, left = self.say_yes(self.check(self.gesture, pin=True))
                self.stopped(found, left)
                time.sleep(3)
                found, left = self.say_yes_to(found["hand"])
                self.assertEqual((found.get("done"), found.get("error"), left), ("done", None, ["/send"]) if not does else (
                    None, "freefall_page_changed", []), found)
                self.assertEqual(self.lab.end().get("unsent"), "moved" if does else None)

    def test_what_a_site_wanted_to_send_later_from_before_the_job_is_told_only_with_its_page(self):
        for path, dropped in (("/saves", None), ("/gives", [self.lab.site])):
            with self.subTest(path):
                self.look("/outbox")
                self.lab.js("window.ready")
                self.assertEqual(self.lab.js("mail('old')"), 1)
                time.sleep(1)
                self.assertIn("/drop", self.lab.gets)
                found, _ = self.press(path)
                self.assertEqual(found.get("done"), "held" if dropped else "done", found)
                ended = self.lab.end()
                self.assertEqual((ended["sure"], ended.get("dropped"), self.sent()), (True, dropped, []), ended)
                self.empty()

    def test_what_the_browser_does_not_tell_is_asked_again(self):
        """For some seconds it does not do as told and forget the site, also when the page is closed already. It is sure
        only once the browser has it no more."""
        call = pilot_client.PilotClient.call
        for loses, sure in ((1, True), (4, True), (99, False)):
            asked = []

            def loses_it(client, method, *args, **more):
                if method == "ServiceWorker.unregister":
                    asked.append(method)
                    if len(asked) <= loses:
                        return {}
                return call(client, method, *args, **more)

            with self.subTest(loses), patch.object(pilot_client.PilotClient, "call", loses_it):
                self.look("/outbox")
                self.lab.js("window.ready")
                self.press("/gives")
                ended = self.lab.end()
                self.assertEqual((ended["sure"], len(asked) > 1, self.sent()), (sure, True, []), ended)

    def test_a_site_may_ask_for_a_later_send_again_once_the_job_is_over(self):
        asks = "mail('mine').then(() => 'accepted', () => 'refused')"
        self.look("/outbox")
        self.lab.js("window.ready")
        self.assertEqual(self.act(self.click("#go"), self.check(self.click("#go"), self.capture()), self.capture()).get("done"), "held")
        self.assertEqual(self.lab.js(asks), "refused")
        self.lab.end()
        self.look("/outbox")
        self.lab.js("window.ready")
        self.assertEqual(self.lab.js(asks), "accepted")
        self.assertIn("/late", self.sent())

    def test_the_browser_of_the_bots_fetches_nothing_in_the_background(self):
        self.look("/gives")
        self.assertFalse(self.lab.js("'BackgroundFetchManager' in window"))

    def test_it_waits_for_ten_minutes_and_no_longer(self):
        self.assertEqual(pilot_hand.WAITS_S, 600)
        began = time.time()
        with patch.object(pilot_hand, "WAITS_S", 3):
            found, _ = self.press("/gives")
        self.assertTrue(began + 3 < found["hand"]["expiresAt"] / 1000 < time.time() + 3)
        self.assertIsNotNone(self.lab.hold.gate.hand)
        time.sleep(3.2)
        self.assertIsNone(self.lab.hold.gate.hand)
        found, left = self.say_yes_to(found["hand"])
        self.assertEqual((found.get("error"), left), ("freefall_page_changed", []), found)
        self.assertEqual(self.lab.end().get("unsent"), "expired")

    def test_only_the_name_of_the_card_lets_it_out(self):
        found, _ = self.press("/gives")
        found, left = self.say_yes_to(dict(name="0" * 32))
        self.assertEqual((found.get("error"), left), ("freefall_page_changed", []), found)
        self.closes()

    def test_another_gesture_takes_it_back(self):
        found, _ = self.press("/gives")
        self.lab.js("void (go.onclick = null)")
        self.assertEqual(self.press_again().get("done"), "done")
        found, left = self.say_yes_to(found["hand"])
        self.assertEqual((found.get("error"), left), ("freefall_page_changed", []), found)


for name in [name for name in dir(SendTest) if name.startswith("test_") and name not in vars(HandTest)]:
    setattr(HandTest, name, None)

if __name__ == "__main__":
    unittest.main()
