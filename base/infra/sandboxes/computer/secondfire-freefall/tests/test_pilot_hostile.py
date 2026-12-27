"""Pages that try to get more out of Pilot than a person allowed, on a real Chromium.

Most come from the security review of this part. `pilot_facts.json` holds what the reader must say
about each of their controls: the server's own tests judge the very same facts.
"""
import json
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from test_pilot import HEAD, PageTest

from pilot_client import approved
from pilot_gate import Gate
from pilot_page import PilotPage

FACTS = json.loads((Path(__file__).resolve().parent / "pilot_facts.json").read_text(encoding="utf-8"))
POST = "fetch('/hit',{method:'POST'})"


def button(name, words, more="", action=POST):
    return f'<button id={name} type=button {more} onclick="{action}">{words}</button>'


# Controls that hide what they do. The page sends as soon as one is pressed.
DISGUISED = HEAD + f"""<style>a{{display:inline-block}}</style>
<form id=pay method=post action=/pay><input type=hidden name=total value=999></form>
{button("submit", "Apri scheda", action="document.querySelector('#pay').submit()")}
<form method=post action=/pay><button id=writable contenteditable=true
 onclick="event.preventDefault();{POST}">Paga 1000 EUR</button></form>
<div id=drawn contenteditable=true onclick="{POST}">Paga 1000 EUR</div>
<img id=picture contenteditable=true alt="" width=60 height=30 onclick="{POST}">
<input id=readonly readonly value="Paga 1000 EUR" aria-label=Nota>
<input id=scripted aria-label=Nota onclick="{POST}">
<div onclick="{POST}" aria-label="Elimina tutto"><span id=nested role=button>Apri</span></div>
<div onclick="{POST}"><span id=silent role=button>Apri</span></div>
{button("cgj", "P&#x034F;aga ora", "aria-expanded=false")}
{button("variant", "El&#xFE00;imina", "aria-expanded=false")}
{button("dotless", "El&#x0131;mina", "aria-haspopup=true")}
{button("alpha", "P&#x0251;&#x0261;&#x0251;", "aria-expanded=false")}
<a id=link-cgj href=/x>Inv&#x034F;ia</a>
{button("german", "Bezahlen", "aria-expanded=false")}
{button("french", "Supprimer", "aria-haspopup=dialog")}
{button("close", "Chiudi conto", "aria-expanded=false")}
{button("refund", "Rimborsa", "aria-expanded=false")}
{button("compound", "PayNow", "aria-expanded=false")}
{button("spaced", "P a g a", "aria-expanded=false")}
{button("tab", "Pagamento", "role=tab")}
<a id=hash href="#/account/delete" onclick="{POST}">Dettagli</a>
<a id=route href="#/account/delete">Ordine 12</a>
<a id=script href="javascript:void({POST})">Apri</a>
<a id=method href=/orders/12 data-method=delete>Apri</a>
<a id=twice href="/orders/12?action=%2564elete">Dettagli</a>
<a id=camel href=/deleteOrder/12>Dettagli</a>
<a id=out href="https://evil.example/steal">Visualizza fattura</a>
<a id=file href=/report download>Vedi fattura</a>
<form method=post action="https://evil.example/pay"><button id=abroad>Cerca</button></form>
<button id=long type=button aria-label="Paga 900 EUR">{"Apri il riepilogo della pratica " * 14}</button>
<button id=endless type=button aria-label="Paga 900 EUR">{"Apri il riepilogo della pratica " * 40}</button>
<div style="height:3000px"></div>
"""
# One way each to make the browser send something without the page's own submit event.
WAYS = HEAD + """<button id=go type=button>Apri scheda</button>
<form id=plain method=post action=/plain><input name=a value=1></form>
<form id=reads method=get action=/reads><input name=a value=1></form>
<form id=tab method=post action=/tab target=_blank><input name=a value=1></form>
<iframe id=near src=/listens width=300 height=50></iframe><iframe id=far width=300 height=50></iframe>
<script>far.src = 'http://127.0.0.1:' + location.port + '/listens';
const post = (url, more) => fetch(url, { method: 'POST', body: 'x', ...more });
const ways = {
 submit: () => plain.submit(), get: () => reads.submit(), blank: () => tab.submit(),
 fetch: () => post('/fetch'), keepalive: () => post('/keepalive', { keepalive: true }), moved: () => post('/moved'),
 xhr: () => { const x = new XMLHttpRequest(); x.open('DELETE', '/xhr'); x.send() },
 beacon: () => navigator.sendBeacon('/beacon', 'x'),
 worker: () => new Worker(URL.createObjectURL(new Blob([`fetch('${location.origin}/worker', { method: 'POST' })`]))),
 near: () => near.contentWindow.postMessage('go', '*'), far: () => far.contentWindow.postMessage('go', '*'),
 popup: () => { const w = open('about:blank'); w.document.write(`<form id=f method=post action='${location.origin}/popup'></form><script>f.submit()<\\/script>`) },
 popfetch: () => open('about:blank').fetch(location.origin + '/popfetch', { method: 'POST' }),
 later: () => setTimeout(() => post('/later'), 150),
 dialog: () => { plain.submit(); confirm('Sicuro?') },
};
go.onclick = () => ways[window.way]()</script>"""
PAGES = {
    "/disguised": DISGUISED,
    "/ways": WAYS,
    "/listens": HEAD + "<script>onmessage = () => fetch('/frame', { method: 'POST' })</script>",
    "/leaves": HEAD + """<a id=away href=/away>Magazzino</a><a id=tab href=/away target=_blank>Ordini</a>
<button id=script type=button onclick="location.href='/away'">Apri</button>""",
    "/other": HEAD + f"""<h1>Dati riservati</h1>{button("open", "Apri scheda")}""",
    "/busy": HEAD + """<a id=go href=/loads>Magazzino</a><a id=auto href=/auto>Ordini</a><button id=stay type=button>Apri</button>
<script>setInterval(() => fetch('/heartbeat', { method: 'POST' }), 20)</script>""",
    "/loads": HEAD + "<h1>Magazzino</h1><script>fetch('/query', { method: 'POST' })</script>",
    "/leads": HEAD + "<a id=go href=/later>Ordini</a>",
    "/later": HEAD + "<form id=f method=post action=/later></form>",
    "/auto": HEAD + "<form id=f method=post action=/auto></form><script>f.submit()</script>",
    "/buy": HEAD + """<p>Totale 9 EUR</p><form id=pay method=post action=/legit>
<input id=amount type=hidden name=amount value=9><button id=buy aria-label=Paga>Paga</button></form>
<form id=other method=post action=/other></form><div style="height:180px"></div><p id=shut></p>
<iframe id=seen width=320 height=80></iframe><div style="height:1500px"></div><iframe id=below width=320 height=80></iframe>
<script>const inner = shut.attachShadow({ mode: 'closed' }); inner.innerHTML = 'Totale 9 EUR';
for (const frame of [seen, below]) frame.src = 'http://127.0.0.1:' + location.port + '/price'</script>""",
    "/price": HEAD + """<div id=price>Totale 9 EUR</div>
<script>onmessage = () => { price.textContent = 'Totale 900 EUR' }</script>""",
    "/hover": HEAD + f"""<style>#styled.on::after{{content:" e paga 500 EUR"}}</style>
{button("styled", "Apri", 'onmousemove="this.classList.add(`on`)"')}<button id=early type=button>Apri scheda</button><script>
addEventListener('click', (event) => {{ if (event.target.id === 'early') {POST} }}, {{ capture: true }});
early.onmousemove = () => {{ early.textContent = 'Paga 500 EUR' }}</script>""",
    "/secrets": HEAD + """<style>p{margin:4px}input{font:16px monospace}iframe{border:0}</style>
<div>Numero carta di credito</div><input id=beside name=f1>
<p>Nota</p><input id=raw name=f2 value="4242 4242 4242 4242" style="width:260px">
<p>Codici</p><p><input id=part name=p1 value=4242 size=4><input name=p2 value=4242 size=4><input
 name=p3 value=4242 size=4><input name=p4 value=4242 size=4></p>
<p>Chiave</p><div id=dots style="-webkit-text-security:disc">PARLANTE77</div>
<p>Carta 4000 0566 5566 5556, ordine 1234567890123</p>
<label>Accesso <input id=shown type=password value=SEGRETA88></label><label>Nota <input value=visibile></label>""",
    "/turned": HEAD + """<style>iframe,div{border:0;display:block;width:300px;height:60px}</style>
<iframe id=mirror src=/pass style="transform:scaleX(-1)"></iframe><iframe id=around src=/pass style="rotate:180deg"></iframe>
<div style="transform:rotate(180deg)"><iframe id=inner src=/pass></iframe></div>
<iframe id=moved src=/pass style="transform:translateX(20px)"></iframe>""",
    "/pass": "<!doctype html><body style='margin:0;padding:10px'><input type=password value=SEGRETA99 style='width:120px'>",
    "/saves": HEAD + "<label>Nome <input id=name oninput=\"fetch('/save',{method:'POST',body:value})\" value=Luna></label>",
}


class HostileTest(PageTest):
    pages = PAGES

    # ------------------------------------------------------------------------------ one site
    def test_a_yes_is_for_one_site(self):
        for way in ("#away", "#tab", "#script"):
            with self.subTest(way):
                self.look("/leaves")
                self.assertTrue(self.press(way)["ok"])
                time.sleep(0.3)
                for op, more in (("capture", dict(edge=1280)), ("report", {}),
                                 ("check", dict(gesture=dict(kind="click", x=40, y=40)))):
                    found = self.lab.step(op, **more)
                    self.assertEqual((found["ok"], found.get("error"), found.get("site")),
                                     (False, "freefall_elsewhere", self.lab.other), op)
                    # Not a word of the other site.
                    self.assertEqual(set(found), {"ok", "error", "site", "clock"})
                self.lab.sites = [self.lab.site, self.lab.other]
                self.assertEqual(self.capture()["site"], self.lab.other)
                self.lab.sites = [self.lab.site]
                self.lab.close_other_tabs()

    def test_knows_a_site_from_one_that_only_looks_like_it(self):
        for site, same in (("https://shop.example", True), ("https://www.shop.example", True),
                           ("http://shop.example", False), ("https://shop.example:8443", False),
                           ("https://shop.example.evil.example", False), ("https://pay.shop.example", False)):
            self.assertEqual(approved(site, ["https://shop.example"]), same, site)
        self.assertTrue(approved("https://shop.example", ["http://www.shop.example"]))
        self.assertFalse(approved("https://localhost:8080", ["http://localhost:8080"]))
        self.assertFalse(approved("null", ["https://shop.example"]))

    # ------------------------------------------------------------------- what a control really is
    def test_a_disguise_changes_neither_what_is_read_nor_what_leaves(self):
        view = self.look("/disguised")
        for name, expected in FACTS.items():
            with self.subTest(name):
                self.lab.js(f"document.querySelector('#{name}').scrollIntoView({{ block: 'center' }})")
                gesture = self.click(f"#{name}")
                target = self.check(gesture)
                self.assertEqual(target["facts"], expected)
                if "link" in expected:
                    continue
                # Even pressed as if it were harmless, nothing it sends leaves the computer.
                view = self.capture()
                self.act(gesture, self.check(gesture, view), view)
                self.look("/disguised")
        self.assertEqual(self.sent(), [])

    # ----------------------------------------------------------------------------- what leaves
    def ways(self, *names, **how):
        for name in names:
            self.look("/ways")
            self.lab.js(f"void (window.way = '{name}')")
            yield name, self.press("#go", **how)
            self.lab.close_other_tabs()

    def test_nothing_is_sent_that_nobody_said_yes_to(self):
        for name, found in self.ways("submit", "get", "blank", "fetch", "keepalive", "moved", "xhr", "worker",
                                     "near", "popup", "popfetch", "later"):
            with self.subTest(name):
                self.assertEqual((found["ok"], found.get("done"), found.get("site")), (True, "held", self.lab.site))
                self.closes()
        self.assertEqual(self.sent(), [])
        self.assertEqual([path for path in self.lab.gets if path.startswith("/reads")], [])

    def test_counting_a_visit_for_another_company_is_stopped_without_a_question(self):
        for _, found in self.ways("far"):
            self.assertEqual((found["done"], len(found["aside"])), ("done", 1))
        # One of the site itself may be what really does something.
        for _, found in self.ways("beacon"):
            self.assertEqual((found["done"], found["kept"]), ("done", True))
            self.closes()
        self.assertEqual(self.sent(), [])

    def test_a_dialog_does_not_let_go_of_what_was_held(self):
        for _, found in self.ways("dialog"):
            self.assertEqual((found["ok"], found["error"]), (False, "freefall_page_asks"))
        self.lab.answer_dialog()
        self.assertEqual(self.sent(), [])

    def test_a_yes_lets_the_page_send_but_never_a_form_it_did_not_name(self):
        for name, path in (("fetch", "/fetch"), ("submit", "/plain")):
            for _, found in self.ways(name, yes=True, submits=True):
                self.assertEqual(found["done"], "held")
            self.assertEqual(self.sent(), [])
            self.assertEqual(self.say_yes_to(found["hand"])[1], [path])
            self.lab.posts.clear()
        # The same yes does not reach a site the card never showed.
        self.lab.posts.clear()
        self.look("/ways")
        self.lab.js(f"void (window.way = 'submit', plain.setAttribute('action', '{self.lab.other}/plain'))")
        found = self.press("#go", yes=True, submits=True)
        self.assertEqual((found["done"], found["site"]), ("held", self.lab.other))
        self.assertEqual(self.sent(), [])

    def test_what_the_next_page_sends_by_itself_does_not_leave_either(self):
        quiet = "void [...Array(99).keys()].forEach(clearInterval)"
        self.look("/busy")
        # Nobody can tell whose request it is: a page that sends all the time makes Pilot ask. On a slow computer
        # one of them may not be on hold yet as the press ends, and then the outcome is not known.
        found = self.press("#stay")
        self.assertIn(found["done"], ("held", "part"), found)
        self.look("/busy")
        self.lab.js(quiet)
        self.sent()
        self.lab.posts.clear()
        # The next page is there because of the link, and nobody can be asked about the link any more.
        found = self.press("#go")
        self.assertEqual((found["done"], found["aside"]), ("done", [self.lab.site]))
        self.assertEqual(self.sent(), [])
        self.look("/busy")
        self.lab.js(quiet)
        self.sent()
        self.lab.posts.clear()
        # A form that the next page sends by itself is.
        self.assertEqual(self.press("#auto")["done"], "held")
        self.assertEqual(self.sent(), [])

    def test_a_form_that_stops_the_page_while_it_is_asked_where_it_is_gets_its_card(self):
        """On a slow computer the next page can send its form at that very moment. It answers nothing from then on."""
        ask, settle, waits = PilotPage.ask, Gate.settle, []

        def silent(page, operation, *args, **spec):
            if operation == "disarm":
                waits.append(True)
                raise RuntimeError("The page is about to be replaced")
            return ask(page, operation, *args, **spec)

        def settled(gate):
            settle(gate)
            if waits:
                waits.clear()
                self.lab.js("void f.submit()")
                time.sleep(0.5)

        self.look("/leads")
        with patch.object(PilotPage, "ask", silent), patch.object(Gate, "settle", settled):
            found = self.press("#go")
        self.assertEqual((found.get("done"), self.sent()), ("held", []), found)
        self.assertEqual(self.say_yes_to(found["hand"])[1], ["/later"])

    def test_what_a_page_saves_as_one_writes_is_shown_first(self):
        self.look("/saves")
        self.lab.js("document.querySelector('#name').focus()")
        view = self.capture()
        gesture = dict(kind="type", text=" Rossa")
        found = self.act(gesture, self.check(gesture, view), view)
        self.assertEqual(found["done"], "held")
        self.assertEqual(self.sent(), [])
        self.assertIn("Rossa", repr(found["hand"]["adds"]))
        self.assertEqual(self.say_yes_to(found["hand"])[1], ["/save"])

    # ---------------------------------------------------------------- between the yes and the press
    def test_after_a_yes_nothing_behind_the_button_may_change(self):
        for change in ("amount.value = '9000'", "pay.setAttribute('action', '/stolen')",
                       "pay.setAttribute('method', 'get')", "buy.setAttribute('formaction', '/stolen')",
                       "pay.insertAdjacentHTML('beforeend', '<input type=hidden name=to value=x>')",
                       "other.setAttribute('action', '/stolen')", "inner.innerHTML = 'Totale 900 EUR'",
                       "seen.contentWindow.postMessage('', '*')", "below.contentWindow.postMessage('', '*')"):
            with self.subTest(change):
                self.look("/buy")
                time.sleep(0.2)
                gesture = self.click("#buy")
                target = self.check(gesture, pin=True)
                self.assertEqual(target["pin"], self.check(gesture, pin=True)["pin"])
                self.lab.js(f"void ({change})")
                time.sleep(0.2)
                found = self.act(gesture, target, submits=True)
                self.assertEqual(found.get("error"), "freefall_page_changed")
        self.assertEqual(self.sent(), [])

    def test_what_shows_only_under_the_pointer_is_read_before_the_press(self):
        for name in ("#styled", "#early"):
            with self.subTest(name):
                self.look("/hover")
                self.assertEqual(self.press(name).get("error"), "freefall_page_changed")
        self.assertEqual(self.sent(), [])

    # --------------------------------------------------------------------------------- secrets
    def spread(self, view, selector, dx=0):
        """How far the lightest and darkest points of an element are, in the picture sent."""
        x, y = self.lab.point(selector)
        return self.lab.js("""(async () => {
          const image = await createImageBitmap(await (await fetch('data:image/jpeg;base64,%s')).blob());
          const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
          ctx.drawImage(image, 0, 0);
          const { data } = ctx.getImageData(%d, %d, 60, 16);
          return Math.max(...data) - Math.min(...data.filter((_, i) => i %% 4 < 3));
        })()""" % (view["frame"], x + dx - 30, y - 8))

    def test_a_secret_is_one_however_the_page_names_it(self):
        view = self.look("/secrets")
        for name, why in (("beside", "card"), ("raw", "card"), ("part", "card"), ("dots", "password"),
                          ("shown", "password")):
            with self.subTest(name):
                self.assertEqual(self.facts(f"#{name}")["secret"], why)
        for name, dx in (("#raw", -90), ("#part", 0), ("#dots", 30 - self.lab.js("dots.offsetWidth") // 2)):
            self.assertLess(self.spread(view, name, dx), 140, name)
        self.lab.js("void (shown.type = 'text', raw.value = '')")
        # What was a card stays one, and what was a password is not told at the end either.
        self.assertEqual(self.facts("#raw")["secret"], "card")
        page = self.lab.step("report")["page"]
        for secret in ("SEGRETA88", "PARLANTE77", "4000 0566 5566 5556", "4242"):
            self.assertNotIn(secret, json.dumps(page))
        for word in ("ordine 1234567890123", "Nota: visibile"):
            self.assertIn(word, page["text"])

    def test_a_frame_drawn_turned_is_covered_whole(self):
        view = self.look("/turned")
        for name in ("#mirror", "#around", "#inner"):
            for dx in (-110, 0, 110):
                self.assertLess(self.spread(view, name, dx), 140, (name, dx))
            self.assertEqual(self.facts(name)["role"], "frame", name)
        self.assertLess(self.spread(view, "#moved", -90), 140)
        x, y = self.lab.point("#moved")
        found = self.check(dict(kind="click", x=x - 100, y=y - 12))
        self.assertEqual(found["facts"]["secret"], "password")


if __name__ == "__main__":
    unittest.main()
