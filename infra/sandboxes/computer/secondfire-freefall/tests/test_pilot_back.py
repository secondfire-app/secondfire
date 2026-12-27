"""The person had the browser of a job to themselves and gave it back. Nothing of theirs is read, and nothing leaves."""
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import test_pilot_login
from test_pilot import HEAD, PageTest

import pilot_guard
import pilot_kept

SENDS = "fetch('/send', { method: 'POST', body: 'ciao' })"
NAME = "<input id=who name=who autocomplete='username webauthn' aria-label='Email o telefono'>"
PAGES = {
    "/home": HEAD + "<h1>Conto</h1>",
    "/told": HEAD + "<h1>Conto entrato-a-mano-1</h1>",
    "/eager": HEAD + f"<h1>Conto</h1><script>{SENDS}</script>",
    "/mine": HEAD + f"""<input id=note value=SEGRETA88><script>new SharedWorker('/busy.js');
      addEventListener('pagehide', () => open('/home', '_blank'))</script>""",
    "/busy.js": "setInterval(() => 0, 50)",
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
        self.lab.client.call("Storage.clearCookies")
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.folder = Path(home.name, "Downloads")
        self.folder.mkdir()
        for one in (patch.dict(os.environ, HOME=home.name), patch.object(self.lab.browser, "cdp_port", lambda: self.lab.port)):
            one.start()
            self.addCleanup(one.stop)

    def only(self, path="/home"):
        return pilot_kept.only(self.lab.browser, self.lab.site + path)

    def back(self, path):
        self.assertTrue(self.only(path))
        found = self.lab.step("back", url=self.lab.site + path, expiresAt=int(time.time() * 1000) + 60_000)
        self.lab.join()
        return found

    def test_only_what_the_site_knows_of_them_stays(self):
        self.lab.show("/mine")
        self.lab.show_in_front("/home", known=False)
        for site, name in ((self.lab.site, "sid"), (self.lab.other, "company")):
            self.lab.client.call("Storage.setCookies", {"cookies": [dict(url=site, secure=True, name=name, value="x")]})
        self.folder.joinpath("estratto.pdf").write_text("x")
        self.folder.joinpath("cartella").mkdir()
        self.assertGreaterEqual(len(pilot_guard.there(self.lab.client)), 3)
        self.assertTrue(self.only())
        self.assertEqual([one["url"] for one in pilot_guard.there(self.lab.client).values()], ["about:blank"])
        self.assertEqual([one["name"] for one in self.lab.client.call("Storage.getCookies")["cookies"]], ["sid"])
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_the_job_goes_on_with_all_that_goes_to_its_site(self):
        for name, domain, more in (("suo", "posta.luna.example", {}), ("comune", ".luna.example", dict(httpOnly=True)),
                                   ("calendario", "calendario.luna.example", {}), ("altro", ".sole.example", {})):
            self.lab.client.call("Storage.setCookies", {"cookies": [dict(more, name=name, value="x", path="/", domain=domain, secure=True)]})
        self.assertTrue(pilot_kept.only(self.lab.browser, "https://posta.luna.example/ordini?da=pilot"))
        left = self.lab.client.call("Storage.getCookies")["cookies"]
        self.assertEqual({one["name"]: (one["domain"], one["httpOnly"]) for one in left},
                         {"suo": ("posta.luna.example", False), "comune": (".luna.example", True)})

    def test_nothing_goes_on_when_a_page_of_theirs_stays(self):
        self.lab.show("/home")
        with patch.object(pilot_kept, "close_tabs", lambda *_: set()), patch.object(pilot_kept, "CLOSES_S", 0.2):
            self.assertFalse(self.only())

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
        self.lab.client.call("Storage.setCookies", {"cookies": [
            dict(url=self.lab.site, secure=True, httpOnly=True, name="sid", value="entrato-a-mano-1")]})
        with patch.dict(self.lab.says, {"/told": {"Set-Cookie": "sid=dopo-di-loro-22; Secure; HttpOnly; Path=/"}}):
            self.back("/told")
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
