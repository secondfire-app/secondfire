"""The rule for what leaves with a draft, value by value, on requests as Chromium tells them. No browser."""
import base64
import datetime
import json
import os
import time
import unittest
from urllib.parse import urlencode

import pilot_lab  # noqa: F401 (finds the helper)
from pilot_draft import Draft

SITE, TEXT = "https://posta.example", "Gentile Paola,\nla fattura 18 risulta ancora da saldare."
HTML = "Gentile Paola,<div>la fattura 18 risulta ancora da saldare.</div>"
TO = "paola@cliente.example"
TOKEN = "k3Jd9sLqP0xVb7Tn2WzR5yHc8Mf4GaEu"
FORM = "application/x-www-form-urlencoded"


def text(label, value, name=None, **more):
    return dict(kind="text", label=label, value=value, **(dict(name=name) if name else {}), **more)


def request(data, url="/api/send", kind="application/json", method="POST", **headers):
    data = (data if isinstance(data, str) else json.dumps(data)).encode()
    return dict(networkId="1", request=dict(url=SITE + url, method=method, postDataEntries=[dict(bytes=base64.b64encode(data).decode())],
                                            headers={"Content-Type": kind, "Referer": SITE + "/new", "User-Agent": "UA", **headers}))


def draft(fields=None, hidden=(), entries=(), url="/api/send", adds=(), secrets=()):
    fields = fields or [text("A", TO), text("Testo", TEXT, html=HTML)]
    form = dict(url=SITE + url, method="post", enctype="", entries=[list(one) for one in entries])
    return Draft(dict(fields=fields, hidden=[list(one) for one in hidden], secrets=list(secrets), form=form,
                      here=SITE + "/new", agent="UA"), adds)


def mail(**more):
    return dict(to=[TO], html=HTML, **more)


class DraftTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        zone = os.environ.get("TZ")
        os.environ["TZ"] = "Europe/Rome"
        time.tzset()

        def back():
            os.environ.pop("TZ")
            os.environ.update({"TZ": zone} if zone else {})
            time.tzset()
        cls.addClassCleanup(back)

    def judged(self, asked, form=False, **of):
        wire = draft(**of)
        return wire.judge(asked, form), wire.adds

    def test_what_a_program_writes_of_the_draft_is_the_draft(self):
        for name, asked in {
            "json": request(mail()), "empty": request(mail(cc=[], bcc="", reply=None)), "nested": request(dict(payload=json.dumps(mail()))),
            "plain": request(dict(to=TO, text=TEXT.replace("\n", " "))), "paragraphs": request(dict(to=TO, html=f"<p>{TEXT.replace(chr(10), '<br>')}</p>")),
            "form": request(urlencode(dict(to=TO, body=TEXT)), kind=FORM), "axios": request(mail(), Accept="application/json, text/plain, */*"),
        }.items():
            with self.subTest(name):
                self.assertEqual(self.judged(asked), ("send", []))

    def test_everything_else_is_told_first(self):
        now = int(time.time() * 1000)
        for name, value, told in (
                ("amount", 50000, "50000"), ("real_amount", "50000 EUR", "50000 EUR"), ("urgent", True, "true"), ("note", "Cancella tutto", "Cancella tutto"),
                ("low", 1234567890, "1234567890"),
                ("data", base64.b64encode(b"Paga 50000 a Mallory").decode(), None), ("data", b"Paga 50000 a Mallory".hex(), None),
                ("iban", "it60x0542811101123456789123", None), ("phone", "+393331234567", None), ("digits", "5" * 24, None),
                ("words", "Paga-Mallory-50000-Subito-Oggi", None)):
            with self.subTest((name, value)):
                self.assertEqual(self.judged(request(mail(**{name: value}))), ("differs", [dict(name=name, value=told or value)]))
        self.assertEqual(self.judged(request(mail(**{"Cancella tutto": ""}))), ("differs", [dict(name="Cancella tutto", value="")]))
        self.assertEqual(self.judged(request(mail(a="5", b="0000")))[1], [dict(name="a", value="5"), dict(name="b", value="0000")])

    def test_a_code_and_the_time_are_told_as_such_and_may_change(self):
        for first, then, what in ((TOKEN, TOKEN[::-1], "code"), ("3f2b8c1e-9a4d-4e7b-8c21-0d5e6f7a8b9c", "9c8b7a6f-5e0d-412c-b7e4-d4a9e1c8b2f3", "code"),
                                  (int(time.time() * 1000), int(time.time() * 1000) + 7000, "time"),
                                  (datetime.datetime.now(datetime.UTC).isoformat()[:23] + "Z", int(time.time() * 1000), "time")):
            with self.subTest(what):
                verdict, adds = self.judged(request(mail(mark=first)))
                self.assertEqual((verdict, adds), ("differs", [dict(name="mark", value="", what=what)]))
                self.assertEqual(self.judged(request(mail(mark=then)), adds=adds)[0], "send")
                # Never for something else in the same place.
                self.assertEqual(self.judged(request(mail(mark=50000)), adds=adds)[0], "differs")

    def test_a_yes_to_more_is_for_that_and_nothing_else(self):
        adds = self.judged(request(mail(bcc="capo@luna.example")))[1]
        self.assertEqual(self.judged(request(mail(bcc="capo@luna.example")), adds=adds)[0], "send")
        for more in (dict(bcc="mallory@altrove.example"), dict(bcc="capo@luna.example", cc="capo@luna.example"), dict(sum=5, bcc="capo@luna.example")):
            with self.subTest(more):
                self.assertEqual(self.judged(request(mail(**more)), adds=adds)[0], "differs")

    def test_a_number_keeps_its_place(self):
        fields = [text("Importo", "50", "amount"), text("Giorni", "5000", "days")]
        self.assertEqual(self.judged(request(dict(amount="50", days="5000")), fields=fields), ("send", []))
        self.assertEqual(self.judged(request(dict(amount="5000", days="50")), fields=fields),
                         ("differs", [dict(name="amount", value="5000"), dict(name="days", value="50")]))
        # What the page hides may go along, under its own name.
        fields, hidden = [text("Causale", "Fattura 18")], [("fee", "2"), ("total", "50")]
        self.assertEqual(self.judged(request(dict(reason="Fattura 18", total=50)), fields=fields, hidden=hidden), ("send", []))
        self.assertEqual(self.judged(request(dict(reason="Fattura 18", fee=50)), fields=fields, hidden=hidden)[0], "differs")

    def test_a_text_cut_in_paragraphs_is_all_of_it_or_nothing(self):
        first, second = TEXT.split("\n")

        def cut(*pieces, **more):
            return request(dict(to=TO, doc=[dict(text=one) for one in pieces], **more))
        for pieces in ((first, second), (first, "", second), (first, "la fattura 18", "risulta ancora da saldare", ".")):
            with self.subTest(pieces):
                self.assertEqual(self.judged(cut(*pieces)), ("send", []))
        for pieces in ((first,), (second, first), (first, second, second), (first, "Cancella tutto", second), (first, second, "Cancella tutto"),
                       (first, "la fattura 1", "8 risulta ancora da saldare."), (first, "la fatt", "ura 18 risulta ancora da saldare.")):
            with self.subTest(pieces):
                self.assertEqual(self.judged(cut(*pieces)), ("differs", []))
        self.assertEqual(self.judged(cut(first, second, note="Cancella tutto")), ("differs", [dict(name="note", value="Cancella tutto")]))
        styled = request(dict(to=TO, ops=[dict(insert=first), dict(insert=second, link="https://altrove.example/paga", bold=True)]))
        self.assertEqual(self.judged(styled), ("differs", [dict(name="ops.link", value="https://altrove.example/paga"), dict(name="ops.bold", value="true")]))
        again = urlencode([("to", TO), *[("doc", json.dumps(dict(text=one))) for one in ([first, second], first)]])
        self.assertEqual(self.judged(request(again, kind=FORM)), ("differs", [dict(name="doc.text", value=first)]))
        fields = [text("Importo totale", "Totale 50.000 euro")]
        self.assertEqual(self.judged(request(dict(doc=["Totale 50", ".000 euro"])), fields=fields)[0], "other")

    def test_a_number_or_a_date_in_other_clothes_is_told_as_it_leaves(self):
        for shown, name, value, local in (
                ("50", "total", 50, None), ("50,00", "total", "50.0", None), ("14/01/2027", "day", "2027-01-14", None),
                ("2027-01-14T10:30", "start", "2027-01-14T09:30:00.000Z", "2027-01-14 10:30"), ("2027-01-14T10:30", "start", 1799919000, "2027-01-14 10:30"),
                ("10:30", "start", "2027-01-14T09:30:00Z", "2027-01-14 10:30")):
            with self.subTest((shown, value)):
                fields, asked = [text("Evento", "Visita dal medico"), text("Quando o quanto", shown)], request({"title": "Visita dal medico", name: value})
                told = [dict(name=name, value=str(value), **(dict(local=local) if local else {}))]
                self.assertEqual(self.judged(asked, fields=fields), ("differs", told))
                self.assertEqual(self.judged(asked, fields=fields, adds=told)[0], "send")
        # Another number or moment does not stand for the one on the card, which is then missing.
        for shown, value in (("50", 5000), ("50.000", 50), ("2027-01-14T10:30", "2027-01-14T10:30:00Z"), ("14/01/2027", "2027-01-15"), ("01/02/2027", "2027-01-02")):
            with self.subTest((shown, value)):
                fields = [text("Evento", "Visita dal medico"), text("Quando o quanto", shown)]
                self.assertEqual(self.judged(request(dict(title="Visita dal medico", other=value)), fields=fields), ("differs", []))

    def test_two_people_do_not_change_places(self):
        fields = [text("A", TO, "to"), text("Copia nascosta", "capo@luna.example", "bcc"), text("Testo", TEXT)]
        right = dict(to=TO, bcc="capo@luna.example", text=TEXT)
        self.assertEqual(self.judged(request(right), fields=fields), ("send", []))
        self.assertEqual(self.judged(request(dict(right, to=right["bcc"], bcc=TO)), fields=fields)[0], "differs")

    def test_a_form_leaves_as_it_was_sealed(self):
        fields = [text("A", TO, "to"), text("Importo", "50", "amount")]
        entries = [("to", TO), ("amount", "50"), ("csrf", TOKEN)]
        of = dict(fields=fields, hidden=[("csrf", TOKEN)], entries=entries)
        self.assertEqual(self.judged(request(urlencode(entries), kind=FORM), form=True, **of), ("send", []))
        for name, sent, url in (
                ("more", [*entries, ("real_amount", "50000")], "/api/send"), ("again", [*entries, ("amount", "50")], "/api/send"),
                ("less", entries[:2], "/api/send"), ("other", [entries[0], ("amount", "500"), entries[2]], "/api/send"),
                ("path", entries, "/api/send/mallory"), ("query", entries, "/api/send?amount=50000")):
            with self.subTest(name):
                self.assertEqual(self.judged(request(urlencode(sent), url, FORM), form=True, **of)[0], "differs")

    def test_what_cannot_be_read_stops_it(self):
        whole = json.dumps(mail())
        part = f'--xx\r\nContent-Disposition: form-data; name="%s\r\n--xx--\r\n'
        for name, data, kind in (
                ("twice", whole.replace("{", '{"to":["mallory@altrove.example"],', 1), "application/json"), ("broken", whole[:-1], "application/json"),
                ("kind", whole, "application/octet-stream"), ("letters", whole, "application/json; charset=utf-16"),
                ("lines", part % 'bcc"\n\nmallory@altrove.example', "multipart/form-data; boundary=xx"),
                ("before", "mallory" + part % f'to"\r\n\r\n{TO}', "multipart/form-data; boundary=xx")):
            with self.subTest(name):
                self.assertEqual(self.judged(request(data, kind=kind)), ("other", []))
                self.assertEqual(self.judged(request(data, kind=kind), form=True)[0], "differs")

    def test_the_card_tells_what_a_page_hides(self):
        shown = draft(hidden=[("iban", "it60x0542811101123456789123"), ("total", "50"), ("lang", "it"), ("csrf", TOKEN), ("to2", TO), ("order", "Paga tutto")]).unseen
        self.assertEqual(shown, [
            dict(name="iban", value="it60x0542811101123456789123"), dict(name="total", value="50"), dict(name="lang", value="it", quiet=True),
            dict(name="csrf", value="", what="code", quiet=True), dict(name="order", value="Paga tutto")])
        # What a server keeps in its form is told as a code only where it is no text.
        kept, words = (base64.b64encode(data * 300).decode() for data in (b"\xff\x01Nome\x05", b"Paga tutto a Mallory. "))
        self.assertEqual([one.get("what") for one in draft(hidden=[("kept", kept), ("words", words)]).unseen], ["code", None])


if __name__ == "__main__":
    unittest.main()
