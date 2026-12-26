"""What outlives the browser of a job: how a site knows that somebody signed in, and the files it gave."""
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import pilot_lab
import test_pilot_login
from test_pilot import HEAD, PageTest

import page_secrets
import pilot_kept

SURE = dict(ok=True, ended=dict(sure=True))


class KeptTest(PageTest):
    @classmethod
    def setUpClass(cls):
        # The same site with https, and none of the tests that go with it.
        test_pilot_login.LoginTest.setUpClass.__func__(cls)
        cls.lab.pages.update({path: HEAD + "<h1>Conto</h1>" for path in ("/in", "/always", "/plain", "/account")})
        cls.lab.says.update({"/in": {"Set-Cookie": "__Host-sid=dentro; Secure; HttpOnly; SameSite=Lax; Path=/"},
                             "/always": {"Set-Cookie": "ricordami=si; Max-Age=86400; Secure; Path=/account"},
                             "/plain": {"Set-Cookie": "lingua=it; Path=/"}})

    @classmethod
    def tearDownClass(cls):
        PageTest.tearDownClass.__func__(cls)
        cls.dir.cleanup()

    def take(self, *sites):
        return pilot_kept.take(self.lab.client, sites)

    def fill(self, site, *cookies):
        self.lab.client.call("Storage.setCookies", {"cookies": [dict(url=site, secure=True, **one) for one in cookies]})

    def setUp(self):
        super().setUp()
        self.lab.client.call("Storage.clearCookies")

    def test_the_next_browser_is_signed_in_and_only_there(self):
        for path in ("/in", "/always", "/plain"):
            self.lab.show(path)
        self.fill(self.lab.other, dict(name="altro", value="x"))
        kept = self.take(self.lab.site)
        self.assertEqual([one["site"] for one in kept], [self.lab.site])
        self.assertEqual({one["name"]: "expires" in one for one in kept[0]["cookies"]},
                         {"__Host-sid": False, "ricordami": True, "lingua": False})
        self.lab.client.call("Storage.clearCookies")
        self.lab.show("/account")
        self.lab.cookies.clear()
        pilot_kept.put(self.lab.port, kept)
        self.lab.show("/account")
        self.assertEqual({one for line in self.lab.cookies for one in line.split("; ")}, {"__Host-sid=dentro", "ricordami=si", "lingua=it"})
        # Not one of them may travel without https from now on, whatever the site said.
        now = self.lab.client.call("Storage.getCookies")["cookies"]
        self.assertEqual({(one["secure"], one["domain"]) for one in now}, {(True, "localhost")})

    def test_no_site_gets_the_cookie_of_another(self):
        self.assertTrue(pilot_kept.of(dict(domain=".luna.example"), "posta.luna.example"))
        for domain, host in ((".luna.example", "altraluna.example"), ("luna.example", "posta.luna.example"), (".posta.luna.example", "luna.example")):
            self.assertFalse(pilot_kept.of(dict(domain=domain), host), domain)
        wrong = dict(name="sid", value="x", domain="127.0.0.1", path="/", httpOnly=True)
        pilot_kept.put(self.lab.port, [dict(site=self.lab.site, cookies=[wrong]),
                                       dict(site=self.lab.site.replace("https", "http"), cookies=[dict(wrong, domain="localhost")])])
        self.assertEqual(self.lab.client.call("Storage.getCookies")["cookies"], [])
        # One for the whole company never travels without https, whatever the site said.
        pilot_kept.put(self.lab.port, [dict(site="https://posta.luna.example", cookies=[dict(wrong, domain=".luna.example")])])
        self.assertEqual([(one["domain"], one["secure"]) for one in self.lab.client.call("Storage.getCookies")["cookies"]], [(".luna.example", True)])
        self.lab.client.call("Storage.clearCookies")
        self.fill(self.lab.site, dict(name="sid", value="x"))
        self.assertEqual(self.take(self.lab.site.replace("https", "http")), [dict(site=self.lab.site.replace("https", "http"), cookies=[])])

    def test_a_site_with_more_than_is_kept_starts_anew(self):
        self.fill(self.lab.site, *(dict(name=f"n{one}", value="x" * 4000) for one in range(40)))
        self.fill(self.lab.other, dict(name="sid", value="x"))
        self.assertEqual([one["site"] for one in self.take(self.lab.site, self.lab.other)], [self.lab.other])


class LeaveTest(unittest.TestCase):
    def setUp(self):
        self.lab = pilot_lab.Lab({"/two": HEAD + "<h1>Magazzino</h1>"})
        self.addCleanup(self.lab.close)
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.folder = Path(home.name, "Downloads")
        self.folder.mkdir()
        for one in (patch.dict(os.environ, HOME=home.name), patch.object(self.lab.browser, "cdp_port", lambda: self.lab.port)):
            one.start()
            self.addCleanup(one.stop)
        self.lab.show("/two")

    def leave(self, reply, **args):
        return pilot_kept.leave(self.lab.browser, args, reply)

    def gone(self):
        try:
            page_secrets.connect(self.lab.port).close()
        except Exception:  # noqa: BLE001 - nobody answers there.
            return True
        return False

    def test_nothing_is_taken_when_nobody_knows_how_the_job_ended(self):
        self.folder.joinpath("a.pdf").write_text("x")
        self.assertEqual(self.leave(dict(ok=True, ended=dict(sure=False)), keep=[self.lab.site], files=True), dict(ok=True, ended=dict(sure=False)))
        self.assertFalse(self.gone())

    def test_the_browser_is_closed_before_its_files_are_named(self):
        for name in ("fattura.pdf", "$(rm).txt", ".nascosto"):
            self.folder.joinpath(name).write_text(name)
        outside = self.folder.parent / "cookies"
        outside.write_text("of the browser")
        self.folder.joinpath("link.txt").symlink_to(outside)
        os.link(outside, self.folder / "same.txt")
        with open(self.folder / "film.mp4", "wb") as large:
            large.truncate(pilot_kept.MOST_FILE + 1)
        # One that is still on its way when the job ends gets there.
        self.folder.joinpath("lento.zip.crdownload").write_text("x")
        arrives = threading.Timer(0.5, lambda: self.folder.joinpath("lento.zip.crdownload").rename(self.folder / "lento.zip"))
        arrives.start()
        self.addCleanup(arrives.join)
        ended = self.leave(dict(SURE, ended=dict(sure=True)), files=True)["ended"]
        self.assertTrue(self.gone())
        self.assertEqual({one["name"]: one.get("why") for one in ended["files"]},
                         {"fattura.pdf": None, "_(rm).txt": None, "film.mp4": "large", "lento.zip": None})
        self.assertNotIn("kept", ended)

    def test_says_what_was_too_much_or_too_late(self):
        for number in range(12):
            self.folder.joinpath(f"{number:02}.txt").write_text("x")
            time.sleep(0.01)
        self.folder.joinpath("grande.zip.crdownload").write_text("x")
        with patch.object(pilot_kept, "ARRIVES_S", 0.2):
            files = self.leave(dict(SURE, ended=dict(sure=True)), files=True)["ended"]["files"]
        self.assertEqual([one.get("why") for one in files], [None] * 10 + ["many"] * 2 + ["unfinished"])

    def test_no_file_is_named_when_nobody_would_hear_of_it(self):
        self.folder.joinpath("a.pdf").write_text("x")
        self.assertEqual(self.leave(dict(SURE, ended=dict(sure=True)), keep=[]), SURE)
        self.assertTrue(self.gone())


if __name__ == "__main__":
    unittest.main()
