"""Final reports on invented pages. Only the read may be repeated."""
import threading
import time
import unittest
from unittest.mock import patch

from test_pilot import HEAD, PageTest
import pilot_page


class ReportTest(PageTest):
    pages = {"/old": HEAD + "<p>Prima pagina</p>",
             "/new": HEAD + "<p>Nuova pagina" + "a" * 15000 + "Esito finale</p>"}

    def test_countdown_keeps_changing_while_the_receipt_is_read(self):
        self.lab.pages["/clock"] = HEAD + """
            <p>Ordine ricevuto</p><p id="count"></p>
            <script>
              let remaining = 10000;
              const tick = () => document.querySelector('#count').textContent = 'Tempo ' + --remaining;
              tick();
              setInterval(tick, 20);
            </script>"""
        self.lab.show("/clock")
        before = self.lab.js("remaining")
        result = self.lab.step("report", cut=True, longReport=True)
        self.assertTrue(result["ok"], result)
        text = result["page"]["text"]
        self.assertIn("Ordine ricevuto", text)
        self.assertLess(int(text.split("Tempo ")[1]), before)
        self.assertEqual(self.lab.posts, [])

    def test_an_outstanding_image_does_not_hide_an_interactive_receipt(self):
        pending = self.lab.waits["/pending.png"] = threading.Event()
        self.lab.pages["/receipt"] = HEAD + "<p>Ordine ricevuto</p><img src='/pending.png'>"
        self.lab.end()
        self.lab.join()
        try:
            self.lab.client.call("Page.navigate", {"url": self.lab.site + "/receipt"}, session_id=self.lab.session)
            deadline = time.monotonic() + 5
            while self.lab.js("document.readyState") != "interactive":
                self.assertLess(time.monotonic(), deadline)
                time.sleep(0.02)
            result = self.lab.step("report", cut=True, longReport=True)
            self.assertTrue(result["ok"], result)
            self.assertEqual(result["page"]["text"], "Ordine ricevuto")
            self.assertEqual(self.lab.js("document.readyState"), "interactive")
        finally:
            pending.set()

    def test_long_report_keeps_both_ends(self):
        self.lab.show("/new")
        page = self.lab.step("report", cut=True, longReport=True)["page"]
        self.assertNotIn("cut", page)
        self.assertEqual(page["text"], "Nuova pagina" + "a" * 15000 + "Esito finale")
        self.assertTrue(page["text"].startswith("Nuova pagina"))
        self.assertTrue(page["text"].endswith("Esito finale"))

    def test_navigation_during_redaction_discards_the_old_page(self):
        self.lab.show("/old")
        hide = pilot_page.pilot_kept.hidden

        def move(client, reply, known):
            if reply["page"]["url"].endswith("/old"):
                self.lab.goes("/new")
            return hide(client, reply, known)

        with patch.object(pilot_page.pilot_kept, "hidden", move):
            result = self.lab.step("report", cut=True, longReport=True)
        self.assertEqual(result["page"]["url"], self.lab.site + "/new")
        self.assertNotIn("Prima pagina", result["page"]["text"])
        self.assertTrue(result["page"]["text"].endswith("Esito finale"))
        self.assertEqual(self.lab.posts, [])

    def test_a_change_of_site_needs_its_own_yes(self):
        self.lab.show("/old")
        read = pilot_page.PilotPage.ask

        def move(page, op, *args, **kwargs):
            result = read(page, op, *args, **kwargs)
            if op == "report":
                self.lab.js(f"location.href = '{self.lab.other}/new'")
            return result

        with patch.object(pilot_page.PilotPage, "ask", move):
            result = self.lab.step("report", cut=True, longReport=True)
        self.assertEqual(result["error"], "freefall_elsewhere")
        self.assertNotIn("page", result)
        self.assertEqual(self.lab.posts, [])

    def test_same_document_can_still_be_writing_the_end(self):
        self.lab.show("/new")
        read = pilot_page.PilotPage.ask

        def append(page, op, *args, **kwargs):
            result = read(page, op, *args, **kwargs)
            if op == "report" and kwargs.get("readyOnly"):
                self.lab.js("document.querySelector('p').append(' Confermato')")
            return result

        with patch.object(pilot_page.PilotPage, "ask", append):
            page = self.lab.step("report", cut=True, longReport=True)["page"]
        self.assertTrue(page["text"].endswith("Confermato"))
        self.assertEqual(self.lab.posts, [])

    def test_limit_is_in_utf16_and_cookies_are_hidden_before_the_gap(self):
        value = "cookie-inventato-12345"
        self.lab.client.call("Storage.setCookies", {"cookies": [
            dict(name="sid", value=value, url=self.lab.site, httpOnly=True)]})
        try:
            self.lab.pages["/huge"] = HEAD + "<p>" + "a" * 23990 + value + "🌻" * 16000 + value + "Fine</p>"
            self.lab.show("/huge")
            page = self.lab.step("report", cut=True, longReport=True)["page"]
            self.assertTrue(page["cut"])
            self.assertLessEqual(len(page["text"].encode("utf-16-le")), 96000)
            self.assertIn("\n[…]\n", page["text"])
            self.assertNotIn("cookie", page["text"])
            self.assertTrue(page["text"].endswith("•••Fine"))
            old = self.lab.step("report", cut=True)["page"]
            self.assertEqual(old["text"], "a" * 12000)
            self.assertTrue(old["cut"])
        finally:
            self.lab.client.call("Storage.clearCookies")


if __name__ == "__main__":
    unittest.main()
