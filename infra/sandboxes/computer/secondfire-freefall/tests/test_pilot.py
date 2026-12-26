"""Pilot's page helper on a real Chromium with invented pages. Needs SECONDFIRE_PILOT_CHROMIUM."""
import json
import time
import unittest

from pilot_lab import Lab

HEAD = "<!doctype html><meta charset=utf-8><title>Prova</title><style>body{font:16px sans-serif;margin:20px}button,a,input,select{margin:8px;padding:8px}</style>"
LOG = "<script>window.log=[];for(const t of ['pointerdown','mousedown','click','keydown','input','submit'])document.addEventListener(t,e=>log.push(t+':'+(e.target.id||e.target.localName)))</script>"
PAGES = {
    "/": HEAD + """
<button id=open type=button>Apri scheda</button>
<button id=ok type=button>OK</button>
<button id=icon type=button><svg width=20 height=20><path d="M0 0h20v20z"/></svg></button>
<button id=styled type=button>Apri</button><style>#styled::after{content:" ed elimina"}</style>
<canvas id=canvas width=120 height=60></canvas>
<a id=link href="/two">Magazzino</a><a id=out href="http://example.test/">Altro sito</a>
<div id=nested onclick="log.push('outer')"><span>Elimina tutto</span> <button id=inner type=button>Apri</button></div>
<form id=form method=post action=/send>
<label for=name>Nome</label><input id=name name=name>
<label>Password <input id=pass type=password name=pass value=segreta123></label>
<label>Numero carta <input id=card name=field7></label>
<select id=choice><option>Uno<option>Due</select>
<label><input id=tick type=checkbox> Urgente</label>
<button id=send>Avanti</button></form>""" + LOG,
    "/two": HEAD + "<h1>Magazzino</h1><button id=open type=button>Apri scheda</button>" + LOG,
    "/hidden": HEAD + """<div id=box style="width:300px;height:80px"></div><script>
document.querySelector('#box').attachShadow({mode: 'closed'}).innerHTML =
 '<button style="width:200px;height:60px">Paga ora</button>'</script>""",
    "/embed": HEAD + """<iframe id=near src=/hidden width=400 height=120></iframe><iframe id=far width=400 height=120></iframe>
<script>document.querySelector('#far').src = 'http://127.0.0.1:' + location.port + '/other'</script>""",
    "/other": HEAD + """<h1 id=price>Totale 9 EUR</h1><script>
onmessage = () => { document.querySelector('#price').textContent = 'Totale 900 EUR' }</script>""",
    "/quiet": HEAD + """<form method=post action=/send><input id=only name=only aria-label=Nota></form>
<form id=later method=post action=/send></form><button id=open type=button>Apri scheda</button>""" + LOG,
    "/shadow": HEAD + """<x-box id=box></x-box><script>
customElements.define('x-box', class extends HTMLElement { constructor() { super();
 const root = this.attachShadow({mode: 'closed'}); root.innerHTML = '<button>Paga ora</button>' } })</script>""",
    "/swap": HEAD + "<button id=open type=button>Apri scheda</button>" + LOG,
    "/ask": HEAD + "<button id=open type=button onclick=\"confirm('Sicuro?')\">Apri scheda</button>",
}


class PageTest(unittest.TestCase):
    """The steps of a gesture, as the server asks for them."""

    pages = {}

    @classmethod
    def setUpClass(cls):
        cls.lab = Lab(cls.pages)

    @classmethod
    def tearDownClass(cls):
        cls.lab.close()

    def setUp(self):
        self.lab.interrupted = False
        self.lab.posts.clear()

    def look(self, path="/"):
        self.lab.show(path)
        return self.capture()

    def capture(self):
        found = self.lab.step("capture", edge=1280)
        self.assertTrue(found["ok"], found)
        return found["view"]

    def click(self, selector):
        x, y = self.lab.point(selector)
        return dict(kind="click", x=x, y=y)

    def check(self, gesture, view=None, **extra):
        found = self.lab.step("check", gesture=gesture, revision=view and view["revision"], **extra)
        self.assertTrue(found["ok"], found)
        return found["target"]

    def act(self, gesture, target, view=None, submits=False, before=None, **extra):
        # What the server sends back with a yes: the draft that the card showed.
        draft = target.get("draft", {}).get("seal")
        return self.lab.step("act", gesture=gesture, seal=target["seal"], submits=submits, **(dict(draft=draft) if draft else {}),
                             revision=view and view["revision"], pin=target.get("pin"),
                             **{"expiresAt": time.time() * 1000 + 60_000, **extra})

    def facts(self, selector):
        return self.check(self.click(selector))["facts"]

    def press(self, selector, submits=False, yes=False, **more):
        """What the person sees asked, and what comes of the press with or without their yes."""
        view = None if yes else self.capture()
        gesture = self.click(selector)
        target = self.check(gesture, view, **(dict(pin=True) if yes else {}))
        return self.act(gesture, target, view, submits=submits, **more)

    def say_yes_to(self, hand, **more):
        """The second card, with all of the request that waits in the browser."""
        found = self.lab.step("send", **{"hand": hand["name"], "expiresAt": time.time() * 1000 + 60_000, **more})
        return found, self.sent()

    def closes(self, *sites):
        """The job ends: every page where something was stopped goes, and nothing it wanted to say leaves then."""
        before = self.lab.posts[:]
        ended = self.lab.end()
        self.assertEqual((ended["sure"], ended.get("closed")), (True, sorted(sites or [self.lab.site])), ended)
        self.assertEqual(self.lab.browser.front_tab(self.lab.port)[1], "about:blank")
        time.sleep(0.3)
        self.assertEqual(self.lab.posts, before)

    def sent(self):
        """What reached the site, also a moment after the last gesture ended."""
        time.sleep(0.4)
        return [path for path, _ in self.lab.posts]


class PilotTest(PageTest):
    pages = PAGES

    def test_a_gesture_lands_once_on_what_was_read(self):
        view = self.look()
        gesture = self.click("#open")
        target = self.check(gesture, view)
        self.assertEqual((target["facts"]["role"], target["facts"]["text"]), ("button", "Apri scheda"))
        done = self.act(gesture, target, view)
        self.assertEqual((done["ok"], done["done"]), (True, "done"))
        self.assertEqual(self.lab.js("log"), ["pointerdown:open", "mousedown:open", "click:open"])

    def test_reads_what_the_picture_does_not_say(self):
        self.look()
        self.assertEqual(self.facts("#icon")["words"], [])
        self.assertIn("Apri ed elimina", self.facts("#styled")["words"])
        self.assertEqual(self.facts("#canvas")["role"], "drawn")
        self.assertEqual(self.facts("#link")["link"], dict(to="page", path="/two"))
        self.assertEqual(self.facts("#out")["link"]["to"], "site")
        self.assertTrue(self.facts("#inner")["nested"])
        self.assertTrue(self.facts("#send")["submits"])
        self.assertEqual(self.facts("#pass")["secret"], "password")
        self.assertEqual(self.facts("#card")["secret"], "card")
        self.assertTrue(self.facts("#tick")["deferred"])
        # What a page hides from every script is still found, also inside a frame of its own site.
        for path, place in (("/shadow", "#box"), ("/hidden", "#box"), ("/embed", "#near")):
            self.look(path)
            self.assertEqual(self.facts(place)["role"], "frame", path)

    def test_names_only_the_controls_a_press_would_reach(self):
        self.look()
        self.lab.js("""(() => {
          const over = document.createElement('div');
          const { x, y, width, height } = document.querySelector('#ok').getBoundingClientRect();
          over.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
          document.body.append(over);
          document.querySelector('#name').value = 'Testo della persona';
          document.querySelector('#name').focus();
        })()""")
        view = self.capture()
        named = {entry["title"]: entry for entry in view["elements"]}
        x, y = self.lab.point("#open")
        found = named["Apri scheda"]
        self.assertEqual(found["role"], "AXButton")
        self.assertTrue(found["x"] < x < found["x"] + found["w"] and found["y"] < y < found["y"] + found["h"])
        self.assertNotIn("OK", named)
        self.assertEqual(named["Password"]["role"], "AXSecureTextField")
        self.assertEqual([entry["title"] for entry in view["elements"] if entry["n"] == view["focus"]], ["Nome"])
        # Names only: what a field holds is not part of them.
        said = json.dumps(view["elements"], ensure_ascii=False)
        self.assertNotIn("segreta123", said)
        self.assertNotIn("Testo della persona", said)

    def test_secrets_never_reach_the_picture(self):
        def spread(view, selector):
            """How far the lightest and darkest points around the field's text are, in the picture sent."""
            x, y = self.lab.point(selector)
            return self.lab.js("""(async () => {
              const image = await createImageBitmap(await (await fetch('data:image/jpeg;base64,%s')).blob());
              const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
              ctx.drawImage(image, 0, 0);
              const { data } = ctx.getImageData(%d, %d, 60, 16);
              return Math.max(...data) - Math.min(...data.filter((_, i) => i %% 4 < 3));
            })()""" % (view["frame"], x - 70, y - 8))

        view = self.look()
        self.assertGreater(spread(view, "#open"), 200)
        self.assertLess(spread(view, "#pass"), 140)
        # A button that shows the password does not uncover it, nor does the text of the answers.
        self.lab.js("document.querySelector('#pass').type = 'text'")
        view = self.capture()
        self.assertLess(spread(view, "#pass"), 140)
        target = self.check(self.click("#pass"), pin=True)
        self.assertEqual(target["facts"]["secret"], "password")
        self.assertNotIn("segreta123", json.dumps(target))
        # The helper itself refuses to type there, whatever it is told.
        self.lab.js("document.querySelector('#pass').focus()")
        gesture = dict(kind="type", text="ciao")
        stopped = self.act(gesture, self.check(gesture, pin=True), pinned=True)
        self.assertEqual((stopped["ok"], stopped["uncertain"]), (False, False))
        self.assertEqual(self.lab.js("document.querySelector('#pass').value"), "segreta123")

    def test_a_page_that_changed_gets_nothing(self):
        # The first two look the same as before.
        for change in ("document.querySelector('#open').ariaLabel = 'Elimina tutto'",
                       "document.querySelector('#open').replaceWith(document.querySelector('#open').cloneNode(true))",
                       "document.querySelector('#open').textContent = 'Elimina tutto'",
                       "document.body.prepend(document.createElement('hr'))"):
            view = self.look("/swap")
            gesture = self.click("#open")
            target = self.check(gesture, view)
            self.lab.js(change)
            found = self.act(gesture, target, view)
            self.assertEqual((found["ok"], found.get("error")), (False, "freefall_page_changed"), change)
            self.assertEqual(self.lab.js("log"), [])
        # A picture of the page before never passes for one of this page.
        self.look("/swap")
        found = self.lab.step("check", gesture=gesture, revision=view["revision"])
        self.assertEqual(found["error"], "freefall_page_changed")

    def test_a_change_under_the_pointer_is_turned_away_inside_the_event(self):
        view = self.look("/swap")
        # The page swaps the button's words when the pointer arrives, after every check.
        self.lab.js("document.querySelector('#open').addEventListener('mousemove', e => { e.target.textContent = 'Paga ora' })")
        gesture = self.click("#open")
        found = self.act(gesture, self.check(gesture, view), view)
        self.assertEqual((found["ok"], found.get("error")), (False, "freefall_page_changed"))
        self.assertEqual(self.lab.js("log"), [])

    def test_a_change_halfway_is_only_part_done(self):
        view = self.look("/swap")
        self.lab.js("document.querySelector('#open').addEventListener('mousedown', e => { e.target.textContent = 'Paga ora' })")
        gesture = self.click("#open")
        found = self.act(gesture, self.check(gesture, view), view)
        self.assertEqual((found["ok"], found["done"]), (True, "part"))
        self.assertEqual(self.lab.js("log"), ["pointerdown:open", "mousedown:open"])

    def test_after_a_yes_only_the_same_page_accepts_the_gesture(self):
        self.look()
        gesture = self.click("#send")
        target = self.check(gesture, pin=True)
        for change, back in (("document.querySelector('#name').value = 'altro'", "document.querySelector('#name').value = ''"),
                             ("document.querySelector('#link').textContent = 'Totale 900 EUR'",
                              "document.querySelector('#link').textContent = 'Magazzino'")):
            self.lab.js(change)
            found = self.act(gesture, target, submits=True)
            self.assertEqual(found.get("error"), "freefall_page_changed", change)
            self.lab.js(back)
        self.assertEqual(self.lab.posts, [])
        found = self.act(gesture, target, submits=True)
        self.assertEqual((found["ok"], found["done"]), (True, "done"))
        time.sleep(0.3)
        self.assertEqual([path for path, _ in self.lab.posts], ["/send"])
        self.lab.posts.clear()

    def test_after_a_yes_a_part_nobody_can_read_must_look_the_same(self):
        self.look("/embed")
        gesture = self.click("#far")
        time.sleep(0.3)
        target = self.check(gesture, pin=True)
        self.assertEqual(target["pin"], self.check(gesture, pin=True)["pin"])
        self.lab.js("document.querySelector('#far').contentWindow.postMessage('', '*')")
        time.sleep(0.3)
        self.assertEqual(self.act(gesture, target).get("error"), "freefall_page_changed")

    def test_a_script_cannot_send_a_form_with_a_gesture_that_only_looked_harmless(self):
        view = self.look("/quiet")
        self.lab.js("document.querySelector('#open').onclick = () => document.querySelector('#later').requestSubmit()")
        gesture = self.click("#open")
        self.act(gesture, self.check(gesture, view), view)
        # A form without a button hears Enter all the same.
        self.lab.js("document.querySelector('#only').focus()")
        gesture = dict(kind="press", key="enter")
        self.act(gesture, self.check(gesture, pin=True))
        time.sleep(0.3)
        self.assertEqual(self.lab.posts, [])

    def test_enter_sends_only_when_the_yes_was_for_sending(self):
        self.look()
        self.lab.js("document.querySelector('#name').focus()")
        gesture = dict(kind="press", key="enter")
        target = self.check(gesture)
        self.assertTrue(target["facts"]["deferred"])
        found = self.act(gesture, self.check(gesture, pin=True))
        time.sleep(0.3)
        self.assertEqual(self.lab.posts, [], found)
        self.look()
        self.lab.js("document.querySelector('#name').focus()")
        found = self.act(gesture, self.check(gesture, pin=True), submits=True)
        self.assertEqual((found["ok"], found["done"]), (True, "done"))
        time.sleep(0.3)
        self.assertEqual([path for path, _ in self.lab.posts], ["/send"])
        self.lab.posts.clear()

    def test_writes_moves_and_scrolls(self):
        view = self.look()
        gesture = self.click("#name")
        self.assertEqual(self.act(gesture, self.check(gesture, view), view)["done"], "done")
        # The keyboard went where Pilot itself put it, so the picture before the click still counts.
        gesture = dict(kind="type", text='Lampada "Aria" è')
        self.assertEqual(self.act(gesture, self.check(gesture, view), view)["done"], "done")
        self.assertEqual(self.lab.js("document.querySelector('#name').value"), 'Lampada "Aria" è')
        for key in ("control+a", "backspace", "tab"):
            gesture = dict(kind="press", key=key)
            self.assertEqual(self.act(gesture, self.check(gesture, view), view)["done"], "done", key)
        self.assertEqual(self.lab.js("document.querySelector('#name').value"), "")
        self.assertEqual(self.lab.js("document.activeElement.id"), "pass")
        gesture = self.click("#choice")
        view = self.capture()
        self.assertEqual(self.act(gesture, self.check(gesture, view), view)["done"], "done")
        self.assertEqual(self.lab.js("document.activeElement.id"), "choice")
        self.lab.js("document.body.style.height = '4000px'")
        gesture = dict(kind="scroll", x=500, y=400, dx=0, dy=300)
        view = self.capture()
        self.assertEqual(self.act(gesture, self.check(gesture, view), view)["done"], "done")
        time.sleep(0.4)
        self.assertGreater(self.lab.js("scrollY"), 100)

    def test_a_person_on_the_screen_stops_it_and_an_expired_gesture_never_starts(self):
        view = self.look()
        gesture = self.click("#open")
        target = self.check(gesture, view)
        late = self.lab.step("act", gesture=gesture, seal=target["seal"], submits=False,
                             revision=view["revision"], expiresAt=time.time() * 1000 - 1)
        self.assertEqual((late["ok"], late["uncertain"]), (False, False))
        # Someone moved the mouse between the look and the press, and is still now.
        clock, self.lab.touched = time.time() * 1000 - 500, time.time() - 0.2
        between = self.act(gesture, target, view, since=int(clock))
        self.assertEqual((between["ok"], between["uncertain"]), (False, False))
        self.lab.touched = None
        self.lab.interrupted = True
        stopped = self.act(gesture, target, view)
        self.assertEqual((stopped["ok"], stopped["uncertain"]), (False, False))
        self.assertEqual(self.lab.js("log"), [])

    def test_a_page_that_asks_something_is_left_to_the_person(self):
        view = self.look("/ask")
        gesture = self.click("#open")
        found = self.act(gesture, self.check(gesture, view), view)
        self.assertEqual((found["ok"], found["uncertain"], found["error"]), (False, True, "freefall_page_asks"))


if __name__ == "__main__":
    unittest.main()
