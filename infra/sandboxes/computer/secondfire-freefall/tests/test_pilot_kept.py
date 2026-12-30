"""What outlives the browser of a job: how a site knows that somebody signed in, and the files it gave."""
import json
import os
import re
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote, unquote

import pilot_lab
import test_pilot_login
from test_pilot import HEAD, PageTest

import page_secrets
import pilot_gate
import pilot_kept
import pilot_page

SURE = dict(ok=True, ended=dict(sure=True))


class KeptTest(PageTest):
    @classmethod
    def setUpClass(cls):
        # The same site with https, and none of the tests that go with it.
        test_pilot_login.LoginTest.setUpClass.__func__(cls)
        cls.lab.pages.update({path: HEAD + "<h1>Conto</h1>" for path in ("/in", "/always", "/plain", "/open", "/account")})
        cls.lab.says.update({"/in": {"Set-Cookie": "__Host-sid=dentro-davvero-1; Secure; HttpOnly; SameSite=Lax; Path=/"},
                             "/always": {"Set-Cookie": "ricordami=per-sempre-7f3a; Max-Age=86400; Secure; HttpOnly; Path=/account"},
                             # A script can read the first, and the second would travel without https.
                             "/plain": {"Set-Cookie": "lingua=it; Secure; Path=/"},
                             "/open": {"Set-Cookie": "aperto=si; HttpOnly; Path=/"}})

    @classmethod
    def tearDownClass(cls):
        PageTest.tearDownClass.__func__(cls)
        cls.dir.cleanup()

    def take(self, *sites):
        return pilot_kept.take(self.lab.client, sites)

    def fill(self, site, *cookies):
        self.lab.client.call("Storage.setCookies", {"cookies": [dict(dict(url=site, secure=True, httpOnly=True), **one) for one in cookies]})

    def setUp(self):
        super().setUp()
        self.lab.client.call("Storage.clearCookies")

    def test_the_next_browser_is_signed_in_and_only_there(self):
        for path in ("/in", "/always", "/plain", "/open"):
            self.lab.show(path)
        self.fill(self.lab.other, dict(name="altro", value="x"))
        kept = self.take(self.lab.site)
        self.assertEqual([one["site"] for one in kept], [self.lab.site])
        self.assertEqual({one["name"]: "expires" in one for one in kept[0]["cookies"]}, {"__Host-sid": False, "ricordami": True})
        self.lab.client.call("Storage.clearCookies")
        self.lab.show("/account")
        self.lab.cookies.clear()
        pilot_kept.put(self.lab.client, kept[0])
        self.lab.show("/account")
        self.assertEqual({one for line in self.lab.cookies for one in line.split("; ")}, {"__Host-sid=dentro-davvero-1", "ricordami=per-sempre-7f3a"})
        now = self.lab.client.call("Storage.getCookies")["cookies"]
        self.assertEqual({(one["secure"], one["httpOnly"], one["domain"]) for one in now}, {(True, True, "localhost")})

    def test_a_cookie_that_goes_further_than_its_site_is_not_kept(self):
        own = dict(name="sid", value="biscotto-finto-1234", domain="posta.luna.example", path="/", httpOnly=True, secure=True)
        self.assertTrue(pilot_kept.private(own))
        for more in (dict(domain=".luna.example"), dict(httpOnly=False), dict(secure=False), dict(partitionKey={"topLevelSite": "https://sole.example"})):
            self.assertFalse(pilot_kept.private({**own, **more}), more)
        for domain in ("posta.luna.example", ".luna.example", "calendario.luna.example"):
            self.lab.client.call("Storage.setCookies", {"cookies": [dict(own, domain=domain, name=domain.replace(".", "-"))]})
        found = self.take("https://posta.luna.example", "https://calendario.luna.example", "http://posta.luna.example")
        self.assertEqual([(one["site"], [cookie["name"] for cookie in one["cookies"]]) for one in found],
                         [("https://posta.luna.example", ["posta-luna-example"]), ("https://calendario.luna.example", ["calendario-luna-example"])])
        self.lab.client.call("Storage.clearCookies")
        pilot_kept.put(self.lab.client, dict(site="http://posta.luna.example", cookies=[dict(name="sid", value="x", path="/")]))
        self.assertEqual(self.lab.client.call("Storage.getCookies")["cookies"], [])

    def test_the_first_page_gets_its_sign_in_only_once_all_that_leaves_is_held(self):
        self.lab.pages["/tries"] = HEAD + "<h1>Conto</h1><script>fetch('/send', { method: 'POST' }).catch(() => 0)</script>"
        given = dict(site=self.lab.site, cookies=[dict(name="sid", value="dentro-davvero", path="/")])

        def start():
            self.lab.end()
            self.lab.join()
            self.lab.client.call("Page.navigate", {"url": "about:blank"}, session_id=self.lab.session)
            while self.lab.browser.front_tab(self.lab.port)[1] != "about:blank":
                time.sleep(0.02)
            self.lab.cookies.clear()
            self.lab.posts.clear()
            found = self.lab.step("start", url=self.lab.site + "/tries", expiresAt=int(time.time() * 1000) + 60_000, signIn=given)
            self.lab.join()
            return found

        found = start()
        self.assertEqual((found["ok"], found.get("done"), self.sent()), (True, "done", []), found)
        self.assertIn("sid=dentro-davvero", self.lab.cookies)
        self.lab.client.call("Storage.clearCookies")
        # Where the first page cannot be held, the browser never hears of it.
        ready, asked = pilot_gate.Gate.nothing_yet, []

        def nobody_holds(gate, *page, **how):
            if how.get("first"):
                asked.append(gate)
                raise RuntimeError("Nobody holds")
            return ready(gate, *page, **how)

        with patch.object(pilot_page.pilot_kept, "put") as given_back, patch.object(pilot_gate.Gate, "nothing_yet", nobody_holds):
            self.assertTrue(start().get("stopped"))
        self.assertEqual(len(asked), 1)
        given_back.assert_not_called()
        self.assertEqual(self.lab.cookies, [])

    def test_hiding_whole_cookies_before_cutting_can_leave_room_for_the_end(self):
        value = "biscotto-tutto-inventato"
        self.fill(self.lab.site, dict(name="sid", value=value, httpOnly=True))
        for name, length, cut in (("whole", 12000, False), ("fits", 12001, False), ("longer", 12100, True)):
            with self.subTest(name):
                self.lab.pages[f"/{name}"] = HEAD + f"<p>{value}{'a' * (length - len(value))}</p>"
                self.lab.show(f"/{name}")
                page = self.lab.step("report", cut=True)["page"]
                self.assertEqual(len(page["text"]), min(12000, length - len(value) + 3))
                self.assertTrue(page["text"].startswith("•••"))
                self.assertEqual(page.get("cut", False), cut)
                # A server of before did not ask, and would refuse the answer.
                self.assertNotIn("cut", self.lab.step("report")["page"])

    def test_what_a_site_knows_the_browser_by_is_told_to_nobody(self):
        value = "a7f3+biscotto/finto=99"
        self.fill(self.lab.site, dict(name="sid", value=quote(value, safe=""), httpOnly=True), dict(name="tema", value="scurissimo", httpOnly=True))
        self.lab.pages["/says"] = (HEAD + f"<title>{value}</title><p>Sessione {value}, tema scurissimo</p>"
                                   f"<button aria-label='Esci {value}'>Esci</button><a href='/data?s={quote(value, safe='')}'>Dati</a>")
        self.lab.show(f"/says?s={quote(value, safe='')}")
        told = self.lab.step("report")
        self.assertTrue(told["ok"], told)
        self.assertIn("Sessione •••, tema scurissimo", told["page"]["text"])
        seen = self.lab.step("capture", edge=1280)
        checked = self.lab.step("check", gesture=self.click("button"), pin=True)
        for one in (told, seen, checked):
            text = json.dumps(dict(one, view=dict(one.get("view") or {}, frame="")), ensure_ascii=False)
            self.assertIn("•••", text)
            self.assertNotIn("biscotto", text)

    def test_a_text_that_is_cut_does_not_end_with_the_beginning_of_it(self):
        self.fill(self.lab.site, dict(name="sid", value="biscotto-finto-1234", httpOnly=True))
        self.assertEqual(pilot_kept.hidden(self.lab.client, dict(title="Conto biscotto-fin", seal="biscotto-finto-1234"), set()),
                         dict(title="Conto •••", seal="biscotto-finto-1234"))

    def test_a_short_value_that_is_no_word_or_number_is_told_to_nobody_either(self):
        told = dict(text="Codice a7f3b2 o A7F3B2, lotto xa7f3b2 del 2027, tema scuro", url="https://posta.example/xa7f3b2/a7f3b2")
        self.assertEqual(pilot_kept.hidden(self.lab.client, told, {"a7f3b2", "2027", "scuro", "x1"}),
                         dict(text="Codice ••• o •••, lotto xa7f3b2 del 2027, tema scuro", url="https://posta.example/xa7f3b2/•••"))

    def test_a_short_value_is_found_by_one_rule_in_a_text_an_address_and_a_name(self):
        for value in ("a7f3b", "a7f3b2", "a7f3b2c", "a+7/b", "%6197b2", "a7%2Bb29"):
            with self.subTest(value):
                plain, address = unquote(value), quote(value, safe="")
                named = re.sub(r"[/%]", "_", plain)
                told = dict(text=f"Ordine {plain}. Pratica 12-{plain}-9, lotto x{plain} e {plain}9",
                            url=f"https://posta.example/r/{address}?da=%3D{address}")
                self.assertEqual(pilot_kept.hidden(self.lab.client, told, {value}),
                                 dict(text=f"Ordine •••. Pratica 12-•••-9, lotto x{plain} e {plain}9",
                                      url=f"https://posta.example/r/•••?da=%3D•••"))
                self.assertEqual([pilot_kept.named(f"{name}.pdf", {value}) for name in (named, f"estratto_{named}_2027", f"x{named}")],
                                 ["download.pdf", "download.pdf", f"x{named}.pdf"])
        # Only a few letters are left of these, and they are words and numbers of any page.
        for value in ("%41%42", "%31%32%33"):
            told = dict(text="AB, 123")
            self.assertEqual(pilot_kept.hidden(self.lab.client, told, {value}), told)

    def test_a_site_with_more_than_is_kept_starts_anew(self):
        self.fill(self.lab.site, *(dict(name=f"n{one}", value="x" * 4000) for one in range(40)))
        self.fill(self.lab.other, dict(name="sid", value="biscotto-finto-1234"))
        self.assertEqual([one["site"] for one in self.take(self.lab.site, self.lab.other)], [self.lab.other])

    def test_a_site_with_a_value_that_nobody_could_hide_starts_anew(self):
        for value in ("si", "1234567", "scurissimo"):
            self.fill(self.lab.site, dict(name="sid", value="biscotto-finto-1234"), dict(name="tema", value=value))
            self.assertEqual(self.take(self.lab.site), [], value)
        self.fill(self.lab.site, dict(name="tema", value=""))
        self.assertEqual(len(self.take(self.lab.site)[0]["cookies"]), 2)

    def test_a_value_that_the_site_changed_during_the_job_is_still_told_to_nobody(self):
        given, second = "primo-biscotto-1234", "secondo-biscotto-5678"
        self.lab.pages.update({"/first": HEAD + "<p>Uno</p><script>fetch('/turns').then(() => fetch('/turned')).then(() => document.title = 'Fatto')</script>",
                               "/turns": "x", "/turned": "x"})
        for path, value in (("/turns", second), ("/turned", "terzo-biscotto-9012")):
            self.lab.says[path] = {"Set-Cookie": f"sid={value}; Secure; httponly; Path=/"}
        self.lab.end()
        self.lab.join()
        self.lab.client.call("Page.navigate", {"url": "about:blank"}, session_id=self.lab.session)
        while self.lab.browser.front_tab(self.lab.port)[1] != "about:blank":
            time.sleep(0.02)
        found = self.lab.step("start", url=self.lab.site + "/first", expiresAt=int(time.time() * 1000) + 60_000,
                              signIn=dict(site=self.lab.site, cookies=[dict(name="sid", value=given, path="/")]))
        self.assertTrue(found["ok"], found)
        self.lab.join()
        self.assertEqual({one["value"] for one in self.lab.client.call("Storage.getCookies")["cookies"]}, {"terzo-biscotto-9012"})
        self.lab.js(f"document.querySelector('p').textContent = 'Era {given}, poi {second}'")
        self.assertIn("Era •••, poi •••", self.lab.step("report")["page"]["text"])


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
        ended = self.leave(dict(SURE, ended=dict(sure=True), known=[]), files=True)["ended"]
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

    def test_no_file_is_whole_while_the_browser_may_still_write(self):
        self.folder.joinpath("fattura.pdf").write_text("a half")
        # It answers no more, and is still there.
        with patch.object(pilot_kept, "ENDS_S", 0.5), patch.object(pilot_kept, "runs", return_value=True):
            files = self.leave(dict(SURE, ended=dict(sure=True)), files=True)["ended"]["files"]
        self.assertEqual(files, [dict(name="download", why="unfinished")])

    def test_what_a_site_knows_the_browser_by_is_kept_only_once_the_browser_is_gone(self):
        asked = dict(keep=[self.lab.site], theirs=self.lab.site + "/two")
        with patch.object(pilot_kept, "ENDS_S", 0.5), patch.object(pilot_kept, "runs", return_value=True):
            self.assertEqual(self.leave(dict(SURE, ended=dict(sure=True)), **asked)["ended"], dict(sure=True))

    def test_the_browser_of_a_person_passes_on_how_the_site_knows_them_and_none_of_their_files(self):
        self.folder.joinpath("estratto.pdf").write_text("x")
        self.lab.client.call("Storage.setCookies", {"cookies": [dict(url=self.lab.site, name="sid", value="biscotto-finto-1234", httpOnly=True)]})
        ended = self.leave(dict(SURE, ended=dict(sure=True, none=True)), theirs=self.lab.site + "/two")["ended"]
        self.assertTrue(self.gone())
        self.assertEqual([(one["name"], one["value"]) for one in ended.pop("theirs")], [("sid", "biscotto-finto-1234")])
        self.assertEqual(ended, dict(sure=True, none=True))

    def test_no_file_is_called_like_what_only_the_browser_may_have(self):
        for name in ("estratto_primo-biscotto_1234.pdf", "fattura.pdf"):
            self.folder.joinpath(name).write_text("x")
        ended = self.leave(dict(SURE, ended=dict(sure=True), known=["primo/biscotto+1234"]), files=True)
        self.assertEqual({one["name"] for one in ended["ended"]["files"]}, {"download.pdf", "fattura.pdf"})
        self.assertNotIn("known", ended)

    def test_a_short_value_with_signs_is_kept_out_of_a_name_as_out_of_a_text(self):
        for value, name in (("a1-b2_c3", "estratto a1-b2_c3.pdf"), ("a1/b2+c3", "estratto a1_b2 c3.pdf"), ("-_-_-_-_", "estratto -_-_-_-_.pdf")):
            self.assertTrue(pilot_kept.written({value}))
            self.assertEqual((pilot_kept.named(name, {value}), pilot_kept.named("fattura.pdf", {value})), ("download.pdf", "fattura.pdf"))

    def test_the_end_of_a_name_tells_it_as_little_as_the_rest(self):
        for value in ("a7f3b", "a7f3b2", "A7f3b2c", "primo.a7f3", "biscotto-finto.1234"):
            for name in (f"report.{value}", f"{value}.{value}", f"report.pdf.{value}"):
                self.folder.joinpath(name).write_text("x")
            self.folder.joinpath("report.2027").write_text("x")
            with self.subTest(value):
                found = [one["name"] for one in pilot_kept.files(self.lab.browser, self.folder, {value})]
                self.assertEqual(sorted(found), ["download", "download (1)", "download (2)", "report.2027"])
                self.assertEqual([pilot_kept.named(name, None) for name in (f"report.{value}", "report.PDF")], ["download", "download.pdf"])
            for one in self.folder.iterdir():
                one.unlink()

    def test_nor_like_anything_when_whoever_knew_that_is_gone(self):
        self.folder.joinpath("fattura.pdf").write_text("x")
        self.assertEqual([one["name"] for one in self.leave(dict(SURE, ended=dict(sure=True)), files=True)["ended"]["files"]], ["download.pdf"])

    def test_no_file_is_named_when_nobody_would_hear_of_it(self):
        self.folder.joinpath("a.pdf").write_text("x")
        self.assertEqual(self.leave(dict(SURE, ended=dict(sure=True)), keep=[]), SURE)
        self.assertTrue(self.gone())


if __name__ == "__main__":
    unittest.main()
