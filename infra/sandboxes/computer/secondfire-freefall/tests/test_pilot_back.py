"""The person had the browser of a job to themselves, and the job goes on in another one, held from its first page on."""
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
            self.lab.client.call("Storage.setCookies", {"cookies": [dict(dict(value="x", path="/", secure=True), **one)]})

    def back(self, path, theirs=()):
        found = self.lab.step("start", url=self.lab.site + path, expiresAt=int(time.time() * 1000) + 60_000, theirs=list(theirs))
        self.lab.join()
        return found

    def test_the_next_browser_gets_all_that_goes_to_its_site_and_nothing_else(self):
        self.cookies(dict(name="suo", domain="posta.luna.example"), dict(name="comune", domain=".luna.example", httpOnly=True, sameSite="Lax"),
                     dict(name="resta", domain="posta.luna.example", expires=int(time.time()) + 3600),
                     dict(name="calendario", domain="calendario.luna.example"), dict(name="altro", domain=".sole.example"))
        url = "https://posta.luna.example/ordini?da=pilot"
        theirs = pilot_kept.passes(self.lab.client, url)
        self.lab.client.call("Storage.clearCookies")
        pilot_kept.hand(self.lab.client, url, theirs)
        now = self.lab.client.call("Storage.getCookies")["cookies"]
        self.assertEqual({one["name"]: (one["domain"], one["httpOnly"], one.get("sameSite"), one["session"]) for one in now},
                         {"suo": ("posta.luna.example", False, None, True), "comune": (".luna.example", True, "Lax", True),
                          "resta": ("posta.luna.example", False, None, False)})
        # What the company knows of them for all its sites goes on in this job alone: its end keeps none of it.
        self.cookies(dict(name="solo-qui", domain="posta.luna.example", httpOnly=True, value="biscotto-finto-1234"))
        kept = pilot_kept.take(self.lab.client, ["https://posta.luna.example", "https://luna.example"])
        self.assertEqual([[cookie["name"] for cookie in one["cookies"]] for one in kept], [["solo-qui"], []])

    def test_a_site_with_more_than_goes_on_is_signed_in_to_again(self):
        self.cookies(*(dict(name=f"n{one}", domain="posta.luna.example", value="x" * 4000) for one in range(40)))
        self.assertEqual(pilot_kept.passes(self.lab.client, "https://posta.luna.example/"), [])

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
