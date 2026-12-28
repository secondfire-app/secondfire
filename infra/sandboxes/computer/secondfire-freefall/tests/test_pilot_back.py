"""The person had the browser of a job to themselves, and the job goes on in another one, held from its first page on."""
import json
import time
import unittest
from unittest.mock import patch

import test_pilot_login
from test_pilot import HEAD, PageTest

import pilot_kept

SENDS = "fetch('/send', { method: 'POST', body: 'ciao' })"
NAME = "<input id=who name=who autocomplete='username webauthn' aria-label='Email o telefono'>"
PAGES = {
    "/home": HEAD + "<h1>Conto</h1>",
    "/told": HEAD + "<h1>Conto entrato-a-mano-1</h1>",
    "/eager": HEAD + f"<h1>Conto</h1><script>{SENDS}</script>",
    "/leads": HEAD + "<script>location = 'https://127.0.0.1:PORT/home'</script>",
    "/who": HEAD + f"<form method=post action=/send>{NAME}<input type=password hidden><button>Avanti</button></form>",
    "/profile": HEAD + f"<form method=post action=/send>{NAME}<input id=city aria-label=Paese><button>Salva</button></form>",
}


class BackTest(PageTest):
    @classmethod
    def setUpClass(cls):
        test_pilot_login.LoginTest.setUpClass.__func__(cls)
        port = str(cls.lab.server.server_address[1])
        cls.lab.pages.update({path: page.replace("PORT", port) for path, page in PAGES.items()})

    @classmethod
    def tearDownClass(cls):
        PageTest.tearDownClass.__func__(cls)
        cls.dir.cleanup()

    def setUp(self):
        super().setUp()
        self.lab.end()
        self.lab.join()
        self.lab.client.call("Storage.clearCookies")
        self.lab.client.call("Page.navigate", {"url": "about:blank"}, session_id=self.lab.session)
        while self.lab.browser.front_tab(self.lab.port)[1] != "about:blank":
            time.sleep(0.02)

    def cookies(self, *all_of_them):
        for one in all_of_them:
            self.lab.client.call("Storage.setCookies", {"cookies": [dict(dict(value="biscotto-finto-1234", path="/", secure=True, httpOnly=True), **one)]})

    def back(self, path, theirs=()):
        found = self.lab.step("start", url=self.lab.site + path, expiresAt=int(time.time() * 1000) + 60_000, theirs=list(theirs))
        self.lab.join()
        return found

    def test_the_next_browser_gets_what_goes_to_its_site_and_nothing_else(self):
        self.cookies(dict(name="suo", domain="posta.luna.example"), dict(name="comune", domain=".luna.example", sameSite="Lax"),
                     dict(name="resta", domain="posta.luna.example", expires=int(time.time()) + 3600),
                     dict(name="calendario", domain="calendario.luna.example"), dict(name="altro", domain=".sole.example"))
        url = "https://posta.luna.example/ordini?da=pilot"
        theirs = pilot_kept.passes(self.lab.client, url)
        self.lab.client.call("Storage.clearCookies")
        pilot_kept.hand(self.lab.client, url, theirs)
        now = self.lab.client.call("Storage.getCookies")["cookies"]
        self.assertEqual({one["name"]: (one["domain"], one["httpOnly"], one.get("sameSite"), one["session"]) for one in now},
                         {"suo": ("posta.luna.example", True, "Lax", True), "comune": (".luna.example", True, "Lax", True),
                          "resta": ("posta.luna.example", True, "Lax", False)})
        # What the company knows of them for all its sites goes on in this job alone: its end keeps none of it.
        self.lab.client.call("Storage.clearCookies")
        self.cookies(dict(name="comune", domain=".luna.example"), dict(name="solo-qui", domain="posta.luna.example"))
        kept = pilot_kept.take(self.lab.client, ["https://posta.luna.example", "https://luna.example"])
        self.assertEqual([[cookie["name"] for cookie in one["cookies"]] for one in kept], [["solo-qui"], []])

    def test_only_what_the_browser_would_send_to_that_very_page_goes_on(self):
        paths = ["/", "/ordini", "/ordini/", "/ord", "/ordini/2027", "/ordini/2027/", "/ordini/2026", "/conto", "/Ordini"]
        for page in ("/ordini", "/ordini/2027", "/ordini2", "/"):
            self.lab.client.call("Storage.clearCookies")
            self.cookies(*(dict(name=f"n{at}", domain="localhost", path=path) for at, path in enumerate(paths)))
            with patch.dict(self.lab.pages, {page: HEAD + "<h1>Conto</h1>"}):
                self.lab.cookies.clear()
                self.lab.show(f"{page}?da=pilot")
            sent = {one.partition("=")[0] for one in self.lab.cookies[0].split("; ")}
            self.assertEqual({one["name"] for one in pilot_kept.passes(self.lab.client, f"{self.lab.site}{page}?da=pilot")}, sent, page)
            self.assertLess(len(sent), len(paths))

    def test_from_another_site_the_next_browser_sends_just_what_theirs_did(self):
        site = self.lab.site + "/conto"
        ways = {
            "itself": (self.lab.site, f"location.assign('{site}')", {"strict", "lax", "none", "unsaid"}),
            "a link": (self.lab.other, f"location.assign('{site}')", {"lax", "none", "unsaid"}),
            "a form": (self.lab.other, "document.querySelector('form').submit()", {"none"}),
            "a frame": (self.lab.other, f"document.querySelector('iframe').src = '{site}'", {"none"}),
        }

        def sends():
            found = {}
            for way, (start, go, _) in ways.items():
                self.lab.client.call("Page.navigate", {"url": start + "/from"}, session_id=self.lab.session)
                self.until(lambda: self.lab.js("location.href + document.readyState") == start + "/fromcomplete")
                for before in (self.lab.gets, self.lab.posts, self.lab.cookies):
                    before.clear()
                self.lab.js(f"void setTimeout(() => {go})")
                self.until(lambda: "/conto" in [*self.lab.gets, *(path for path, _ in self.lab.posts)])
                time.sleep(0.1)
                found[way] = {one.partition("=")[0] for all_of_them in self.lab.cookies for one in all_of_them.split("; ")}
            return found

        with patch.dict(self.lab.pages, {"/from": HEAD + f"<form method=post action='{site}'></form><iframe></iframe>", "/conto": HEAD + "<h1>Conto</h1>"}):
            self.cookies(*(dict(name=name.lower(), domain="localhost", **({} if name == "Unsaid" else dict(sameSite=name))) for name in ("Strict", "Lax", "None", "Unsaid")))
            theirs, went = sends(), pilot_kept.passes(self.lab.client, site)
            kept = pilot_kept.take(self.lab.client, ["https://localhost"])
            expected = {way: names for way, (*_, names) in ways.items()}
            # Theirs is not two minutes old: until then the browser lets a form take one along that says nothing of other sites.
            self.assertEqual(theirs, {**expected, "a form": {"none", "unsaid"}})
            # An earlier version passed on, and kept, one that says nothing of other sites as it was.
            before = lambda all_of_them: [{key: one[key] for key in one if key != "sameSite" or one["name"] != "unsaid"} for one in all_of_them]
            gives = {
                "passed on": lambda: pilot_kept.hand(self.lab.client, site, went),
                "passed on by an earlier version": lambda: pilot_kept.hand(self.lab.client, site, before(went)),
                "kept": lambda: pilot_kept.put(self.lab.client, kept[0]),
                "kept by an earlier version": lambda: pilot_kept.put(self.lab.client, dict(kept[0], cookies=before(kept[0]["cookies"]))),
            }
            for name, give in gives.items():
                with self.subTest(name):
                    self.lab.client.call("Storage.clearCookies")
                    give()
                    self.assertEqual(sends(), expected)

    def until(self, there):
        end = time.monotonic() + 10
        while not there():
            self.assertLess(time.monotonic(), end)
            time.sleep(0.02)

    def test_what_nobody_could_hide_from_the_bot_stays_behind(self):
        self.cookies(dict(name="scritto", domain="posta.luna.example", httpOnly=False), dict(name="comune", domain=".luna.example", httpOnly=False),
                     dict(name="breve", domain="posta.luna.example", value="a7f3b2"), dict(name="parola", domain="posta.luna.example", value="accesso"),
                     dict(name="vuoto", domain="posta.luna.example", value=""), dict(name="suo", domain="posta.luna.example"))
        self.assertEqual({one["name"] for one in pilot_kept.passes(self.lab.client, "https://posta.luna.example/")}, {"vuoto", "suo"})

    def test_a_site_with_more_than_goes_on_is_signed_in_to_again(self):
        self.cookies(*(dict(name=f"n{one}", domain="posta.luna.example", value="x1" * 2000) for one in range(40)))
        self.assertEqual(pilot_kept.passes(self.lab.client, "https://posta.luna.example/"), [])

    def test_the_bot_neither_reads_nor_sees_what_went_on(self):
        sid = "entrato-a-mano-1"
        page = HEAD + f"""<style>p {{ font-size: 24px; margin: 8px }} iframe {{ height: 70px }} #big {{ text-transform: uppercase }}</style>
          <p id=title>Conto di prova</p><p id=whole>{sid}</p><p id=parts><b>entrato</b>-a-<i>mano</i>-1</p><p id=big>{sid}</p>
          <input id=field value="{sid}"><select id=list><option>{sid}</option></select><div id=shadow></div>
          <iframe id=frame srcdoc="<p id=inner style='font-size: 24px'>{sid}</p>"></iframe>
          <svg width=600 height=90 font-size=24><defs><text id=model y=24>{sid}</text></defs><use id=again href=#model x=300 y=30 /><text id=drawn y=75>{sid}</text><use href="/altro.svg#model"/></svg>
          <script>shadow.attachShadow({{ mode: 'open' }}).innerHTML = '<p id=deep style="font-size: 24px">{sid}</p>'</script>"""
        with patch.dict(self.lab.pages, {"/shows": page}):
            self.cookies(dict(name="sid", domain="localhost", value=sid))
            theirs = pilot_kept.passes(self.lab.client, self.lab.site + "/shows")
            self.lab.client.call("Storage.clearCookies")
            self.back("/shows", theirs)
        self.assertIn(f"sid={sid}", self.lab.cookies)
        said = self.lab.step("report")["page"]["text"]
        self.assertIn("Conto di prova", said)
        self.assertNotIn("a-mano", said.lower())
        seen = self.lab.step("capture", edge=1280)
        self.assertNotIn("a-mano", json.dumps(seen["view"]["elements"]).lower())
        # How far the lightest and the darkest point are, in the picture that leaves.
        spread = self.lab.js("""(async () => {
          const image = await createImageBitmap(await (await fetch('data:image/jpeg;base64,%s')).blob());
          const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
          ctx.drawImage(image, 0, 0);
          const inner = document.querySelector('#frame'), around = inner.getBoundingClientRect();
          const all = { title, whole, parts, big, field, list, again, drawn, deep: shadow.shadowRoot.querySelector('#deep'), inner: inner.contentDocument.querySelector('#inner') };
          return JSON.stringify(Object.fromEntries(Object.entries(all).map(([name, node]) => {
            const box = node.getBoundingClientRect(), of = name === 'inner' ? around : { x: 0, y: 0 };
            if (of.y + box.bottom > innerHeight) throw Error(`${name} is not in the picture`);
            const { data } = ctx.getImageData(of.x + box.x + 6, of.y + box.y + 6, 150, box.height - 12);
            const light = data.filter((_, i) => i %% 4 < 3);
            return [name, Math.max(...light) - Math.min(...light)];
          })));
        })()""" % seen["view"]["frame"])
        shown = {name for name, far in json.loads(spread).items() if far > 140}
        self.assertEqual(shown, {"title"}, spread)
        # Where it stands is a place like any other: what is covered is no change of the page.
        self.lab.js("document.querySelector('#title').innerHTML = '<button id=go>Esci entrato-a-mano-1</button>'")
        view = self.lab.step("capture", edge=1280)["view"]
        x, y = self.lab.point("#go")
        found = self.lab.step("check", gesture=dict(kind="click", x=x, y=y), revision=view["revision"], pin=True)
        self.assertTrue(found["ok"], found)

    def test_no_picture_leaves_of_a_page_whose_style_shows_what_went_on(self):
        sid = "entrato-a-mano-1"
        shown = {
            "before": ("#a::before { content: 'entrato-a-mano-1' }", "<p id=a>Conto</p>"),
            "of the element": ("#a::after { content: attr(data-di) }", f"<p id=a data-di={sid}>Conto</p>"),
            "half": ("#a::after { content: 'mano-1' }", "<p id=a>entrato-a-</p>"),
            "large letters": ("#a::after { content: 'entrato-a-mano-1'; text-transform: uppercase }", "<p id=a>Conto</p>"),
            "a short one with words right after it": ("#a::before { content: 'a7f3b2' }", "<p id=a>Conto</p>"),
            "a short one in large letters": ("#a::before { content: 'a7f3b2 '; text-transform: uppercase }", "<p id=a>Conto</p>"),
            "in a list": ("li::marker { content: 'entrato-a-mano-1 ' }", "<ul><li id=a>Conto</ul>"),
            "in a shadow": ("", "<p id=a></p><script>a.attachShadow({ mode: 'open' }).innerHTML = '<style>p::before { content: \\'entrato-a-mano-1\\' }</style><p>Conto</p>'</script>"),
            "in a frame": ("", "<iframe id=a srcdoc=\"<style>p::before { content: 'entrato-a-mano-1' }</style><p>Conto</p>\"></iframe>"),
        }
        plain = {
            "of its own": ("#a::before { content: '» ' } #a::first-letter { color: red }", f"<p id=a>{sid}</p>"),
            "icons and numbers": ("i::before { content: '\\e900' } li { counter-increment: n; list-style: none } li::before { content: counter(n) '. ' }",
                                  f"<p id=a><i></i>{sid}<i></i> a7f3b2<i></i></p><ol><li>Conto<li>Ordini</ol>"),
            "not drawn": ("#a::before { content: 'entrato-a-mano-1'; display: none }", "<p id=a>Conto</p>"),
        }
        for name, (style, body) in {**shown, **plain}.items():
            page = HEAD + f"<style>{style}</style><h1>Conto di prova</h1>{body}"
            short = {"/styled": {"Set-Cookie": "breve=a7f3b2; Secure; HttpOnly; Path=/"}}
            with self.subTest(name), patch.dict(self.lab.pages, {"/styled": page}), patch.dict(self.lab.says, short):
                self.lab.end()
                self.lab.join()
                self.cookies(dict(name="sid", domain="localhost", value=sid))
                theirs = pilot_kept.passes(self.lab.client, self.lab.site + "/styled")
                self.lab.client.call("Storage.clearCookies")
                self.back("/styled", theirs)
                seen = self.lab.step("capture", edge=1280)
                self.assertEqual((seen["ok"], seen.get("error"), "view" in seen), (False, "freefall_no_page", False) if name in shown else (True, None, True))
                if name in shown:
                    # Once the page shows it no more, there is one again.
                    self.lab.js("document.querySelector('#a').remove()")
                    self.assertTrue(self.lab.step("capture", edge=1280)["ok"])

    def test_the_page_is_held_before_it_can_send_anything(self):
        found = self.back("/eager")
        self.assertEqual({key: found.get(key) for key in ("ok", "done", "kept", "opened")}, dict(ok=True, done="done", kept=True, opened=True))
        time.sleep(0.3)
        self.assertEqual(self.lab.posts, [])
        # The hold stays for the rest of the job.
        self.lab.js(f"{SENDS}.catch(() => 0)")
        self.assertEqual(self.lab.posts, [])
        self.assertTrue(self.lab.end()["sure"])

    def test_a_quiet_page_is_simply_there(self):
        found = self.back("/home?da=pilot")
        self.assertEqual((found["ok"], found["done"], "kept" in found), (True, "done", False))
        self.assertEqual(self.lab.js("location.search"), "?da=pilot")

    def test_what_knows_the_person_stays_hidden_once_the_site_replaced_it(self):
        sid = dict(name="sid", value="entrato-a-mano-1", path="/", secure=True, httpOnly=True)
        with patch.dict(self.lab.says, {"/told": {"Set-Cookie": "sid=dopo-di-loro-22; Secure; HttpOnly; Path=/"}}):
            self.back("/told", [sid])
        self.assertIn("sid=entrato-a-mano-1", self.lab.cookies)
        said = self.lab.step("report")["page"]["text"]
        self.assertIn("Conto", said)
        self.assertNotIn("entrato-a-mano-1", said)

    def test_another_site_is_not_read(self):
        found = self.back("/leads")
        self.assertEqual((found["ok"], found["error"], found["site"]), (False, "freefall_elsewhere", self.lab.other))

    def test_a_page_that_first_asks_for_the_name_asks_to_sign_in(self):
        self.look("/who")
        self.assertEqual(self.facts("#who")["secret"], "password")
        self.assertTrue(self.lab.step("report")["page"]["asks"])
        # One field of many is an ordinary one, whatever its name.
        self.look("/profile")
        self.assertNotIn("secret", self.facts("#who"))
        self.assertNotIn("asks", self.lab.step("report")["page"])


if __name__ == "__main__":
    unittest.main()
