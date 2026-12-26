"""The rule for what leaves with a draft, value by value, on requests as Chromium tells them. No browser."""
import base64
import datetime
import json
import os
import random
import string
import time
import unittest
from urllib.parse import urlencode

import pilot_lab  # noqa: F401 (finds the helper)
import pilot_draft
from pilot_draft import Draft

SITE, TEXT = "https://posta.example", "Gentile Paola,\nla fattura 18 risulta ancora da saldare."
HTML = "Gentile Paola,<div>la fattura 18 risulta ancora da saldare.</div>"
TO, MALLORY = "paola@cliente.example", "mallory@altrove.example"
TOKEN = "k3Jd9sLqP0xVb7Tn2WzR5yHc8Mf4GaEu"
FORM = "application/x-www-form-urlencoded"


def text(label, value, name=None, **more):
    return dict(kind="text", label=label, value=value, **(dict(name=name) if name else {}), **more)


def request(data, url="/api/send", kind="application/json", method="POST", **headers):
    data = (data if isinstance(data, str) else json.dumps(data)).encode()
    return dict(networkId="1", request=dict(url=SITE + url, method=method, postDataEntries=[dict(bytes=base64.b64encode(data).decode())],
                                            headers={"Content-Type": kind, "Referer": SITE + "/new", "User-Agent": "UA", **headers}))


def signed(**said):
    """A token as sites sign them: what it says, and a signature nobody can read."""
    parts = [base64.urlsafe_b64encode(json.dumps(one, separators=(",", ":")).encode()).decode().rstrip("=") for one in (dict(alg="HS256"), said)]
    return ".".join([*parts, "-9Zk_2xQvR7bLw0Tf4HsYm1NcE8uJd3GpA6iXoK5Wzr"])


def draft(fields=None, hidden=(), entries=(), url="/api/send", secrets=(), here="/new"):
    fields = fields or [text("A", TO), text("Testo", TEXT, html=HTML)]
    form = dict(url=SITE + url, method="post", enctype="", entries=[list(one) for one in entries])
    return Draft(dict(fields=fields, hidden=[list(one) for one in hidden], secrets=list(secrets), form=form,
                      here=SITE + here, agent="UA"))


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

    def test_a_code_and_the_time_are_told_as_such_and_shown_as_they_are(self):
        for value, what in ((TOKEN, "code"), ("3f2b8c1e-9a4d-4e7b-8c21-0d5e6f7a8b9c", "code"), (int(time.time() * 1000), "time"),
                            (datetime.datetime.now(datetime.UTC).isoformat()[:23] + "Z", "time")):
            with self.subTest(what):
                self.assertEqual(self.judged(request(mail(mark=value))), ("differs", [dict(name="mark", value=str(value), what=what)]))

    def test_a_key_is_never_shown_nor_a_piece_of_it(self):
        """The card says that there is something, and how long it is."""
        opaque = "f8Kq2" * 5
        for name in ("Authorization", "x-auth", "X-Api-Key", "private-key", "x-token", "x-secret"):
            with self.subTest(name):
                self.assertEqual(self.judged(request(mail(), **{name: opaque})), ("differs", [dict(name=name, value="", what="access", length=25)]))
        for name in ("access_token", "api_secret", "client_secret", "bearer_token", "id_token", "idToken", "token", "secret", "signing_secret",
                     "webhook_secret", "session_cookie", "session_id", "api_key_v2", "token2", "secret_1", "password"):
            with self.subTest(name):
                self.assertEqual(self.judged(request(mail(**{name: opaque}))), ("differs", [dict(name=name, value="", what="access", length=25)]))
        self.assertEqual(draft(hidden=[("api_key", opaque)]).unseen[1:], [dict(name="api_key", value="", what="access", length=25, quiet=True)])
        for value in ("k9X2mQp", "xK9-m2P-q7Z-r4L-v8N", "sk_live_q7Z_9Tf_4vW_8Ns_2mK", "TDIGPTJU2I2CQFUYGGZV73GU", "sk_live_" + opaque,
                      "Paga_50000_a_Mallory_" + opaque, "a1b2c3d4-e5f6-7890-abcd-ef1234567890", "12345678901234567890",
                      # What stands where a name does can be the key itself.
                      "Basic " + base64.b64encode(b"sk_live_q7Zx2mKr9TfL4vWb:").decode(), "%73%6b%5f" + opaque, "%ff" + opaque):
            with self.subTest(value):
                self.assertEqual(self.judged(request(mail(api_key=value))), ("differs", [dict(name="api_key", value="", what="access", length=len(value))]))
        # The mark of a form opens nothing.
        self.assertEqual(self.judged(request(mail(csrf_token=TOKEN)))[1], [dict(name="csrf_token", value=TOKEN, what="code")])

    def test_keys_taken_by_chance_do_not_pass_for_words(self):
        chance, letters = random.Random(18), string.ascii_letters
        for signs, size in ((letters + string.digits + "-_", 16), (string.ascii_uppercase + "234567", 24), (string.ascii_lowercase, 12),
                            (string.ascii_lowercase + string.digits, 20), (string.hexdigits[:16], 32), (letters, 8)):
            with self.subTest((signs, size)):
                self.assertLess(sum(pilot_draft.plain("".join(chance.choices(signs, k=size))) is not None for _ in range(5000)), 25)

    def test_what_a_person_can_read_is_shown_whatever_a_page_calls_it(self):
        for value in (MALLORY, "50000.00", "500EUR-500EUR", "50EUR_99EUR", "+393331234567", "+39 333 12 34 567", "Paga_50000_EUR_a_Mallory",
                      "PagaSubitoCinquantamilaEuroAMallory", "invia-tutto-a-mallory", "TransferToMallory 50000", "Paga 50000 a Zoë",
                      "IT60X0542811101000000123456", "IT60-X054-2811-1010-0000-0123-456"):
            for name in ("session_id", "token", "api_key"):
                with self.subTest((name, value)):
                    for sent in (value, "".join(f"%{byte:02x}" for byte in value.encode())):
                        self.assertEqual(self.judged(request(mail(**{name: sent}))), ("differs", [dict(name=name, value=value)]))
        said = signed(to=MALLORY)
        for name, value, told in (("Authorization", "Bearer " + said, '{"alg":"HS256"} {"to":"mallory@altrove.example"}'),
                                  ("Authorization", "Paga 50000 a Mallory", None), ("X-Api-Key", "IT60X0542811101000000123456", None)):
            with self.subTest(value):
                more = self.judged(request(mail(), **{name: value}))[1]
                self.assertEqual([one["value"] for one in more], [told or value])
                self.assertNotIn(said.rpartition(".")[2], repr(more))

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
        apart = request(dict(to=TO, body=dict(text=first), ignored=dict(text=second)))
        self.assertEqual(self.judged(apart), ("differs", []))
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
        plain = [("iban", "it60x0542811101123456789123"), ("total", "50"), ("lang", "mallory"), ("delete_all", "true"), ("order", "Paga tutto"),
                 ("ref", "it60-X054-2811-1011-2345-6789-123"), ("sum", "a1B2-50.000-EUR-c3D4-e5F6"), ("mark", "eyJ1.Paga_50000_EUR_a_Mallory.IT60X0542811101123456789123"),
                 ("blob", base64.b64encode(b"\xffPaga 50000 EUR a mallory@altrove.example\xfe").decode())]
        shown = draft(hidden=[*plain, ("csrf", TOKEN), ("to2", TO), ("token", signed(to=MALLORY))]).unseen
        self.assertEqual(shown, [
            dict(name="", value="/api/send", what="address"), *(dict(name=name, value=value) for name, value in plain),
            dict(name="csrf", value=TOKEN, what="code", quiet=True),
            dict(name="token", value='{"alg":"HS256"} {"to":"mallory@altrove.example"}', what="token")])
        # The words that can be read in what a server keeps in its form are told, and the rest is there as it is.
        kept, said = (base64.b64encode(data).decode() for data in (b"\xff\x01Nome\x05" * 300, b"\xff\x01Nome\x05" * 300 + b"Paga tutto a Mallory"))
        self.assertEqual(draft(hidden=[("kept", kept), ("said", said)]).unseen[1:], [
            dict(name="kept", value=kept, what="code", quiet=True), dict(name="said", value="Paga tutto a Mallory", what="words"),
            dict(name="said", value=said, what="code", quiet=True)])

    def test_the_whole_address_of_a_form_is_told(self):
        for url in ("/pay?amount=50000&to=mallory@altrove.example", "/pay/50000/mallory%40altrove.example"):
            with self.subTest(url):
                self.assertEqual(draft(url=url).unseen, [dict(name="", value=url.replace("%40", "@"), what="address")])
        # A page's own address is one like any other for a script: it is told before it is used.
        here = "/new?amount=50000&to=mallory@altrove.example"
        self.assertEqual(self.judged(request(mail(), url=here, Referer=SITE + here), here=here), ("differs", [
            dict(name="", value="/new", what="address"), dict(name="amount", value="50000"), dict(name="to", value=MALLORY)]))
        self.assertEqual(self.judged(request(mail(), url="/pay/eyJ1.50.paola"))[1], [dict(name="", value="/pay/eyJ1.50.paola", what="address")])

    def test_what_can_be_read_is_never_a_code(self):
        for name, value, told in (("token", signed(to=MALLORY, amount=50000), dict(value='{"alg":"HS256"} {"to":"mallory@altrove.example","amount":50000}', what="token")),
                                  ("blob", base64.b64encode(b"\xffPaga 50000 a Mallory").decode(), {})):
            with self.subTest(name):
                self.assertEqual(self.judged(request(mail(**{name: value}))), ("differs", [dict(dict(name=name, value=value), **told)]))

    def test_a_hidden_value_leaves_under_its_own_name_only(self):
        for name, verdict in (("lang", "send"), ("real_recipient", "differs")):
            with self.subTest(name):
                self.assertEqual(self.judged(request(mail(**{name: "mallory"})), hidden=[("lang", "mallory")])[0], verdict)


if __name__ == "__main__":
    unittest.main()
