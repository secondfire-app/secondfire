"""What of a job is known again in a request, however a site writes it, and which page has to be closed for it."""
import base64
import json
import time
import unittest
from urllib.parse import quote, quote_plus

from test_pilot import HEAD, PageTest

from pilot_own import Own

TEXT = "Ciao Paola, la riunione di giovedì si sposta alle undici."
MAIL = "paola@posta.example"
# As a common counter of visits sends one: numbers, short codes and the address of the page.
COUNT = ("https://count.example/g/collect?v=2&tid=G-4KQ7Z1M2XB&gtm=45je4ca1v9102938475za200&_p=1798260247642&cid=1839201745.1798260201"
         "&ul=it-it&sr=1280x800&sid=1798260201&dl=https%3A%2F%2Fnegozio.example%2Fordini&dt=I%20tuoi%20ordini%20%7C%20Negozio&en=page_view")


def request(url="https://count.example/c", data=b"", kind="text/plain;charset=UTF-8", **headers):
    if isinstance(data, str):
        data = data.encode()
    entries = dict(postDataEntries=[dict(bytes=base64.b64encode(data).decode())], hasPostData=True) if data else {}
    return dict(request=dict(url=url, method="POST", headers={"Content-Type": kind, **headers}, **entries))


class OwnTest(unittest.TestCase):
    own = Own([TEXT, MAIL, "casa"], ["it_IT", "Bonifico istantaneo"])

    def test_what_is_of_the_job_is_found_however_it_is_written(self):
        for text in (TEXT, MAIL, "casa", "Bonifico istantaneo", TEXT[14:34], TEXT.upper(), TEXT.replace(" ", "\n ")):
            said = json.dumps(dict(event="input", props=dict(text=text)))
            packed = base64.b64encode(said.encode()).decode()
            for name, one in dict(
                    plain=request(data=text), json=request(data=said, kind="application/json"),
                    twice=request(data=json.dumps(dict(all=said))), form=request(data="t=" + quote_plus(text), kind="application/x-www-form-urlencoded"),
                    percent=request(data="t=" + quote(quote(text, safe=""), safe="")), base64=request(data="data=" + quote(packed)),
                    url=request(data=base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")), hex=request(data=text.encode().hex()),
                    address=request(url=COUNT + quote("?q=" + text)), header=request(**{"X-Page": quote(text)}),
                    parts=request(data=f'--b\r\nContent-Disposition: form-data; name="t"\r\n\r\n{text}\r\n--b--\r\n', kind="multipart/form-data; boundary=b"),
                    html=request(data="".join(f"&#{ord(char)};" for char in text)),
                    script=request(data="".join(f"\\x{ord(char):02x}" for char in text)), braces=request(data="".join(f"\\u{{{ord(char):x}}}" for char in text)),
                    capitals=request(data=text.upper()), attached=request(data=f"v1_{text}2"),
                    named=request(**{"X-" + text: "1"}),
                    signature=request(data=f"eyJ0.eyJ0.{base64.urlsafe_b64encode(text.encode()).decode().rstrip('=')}")).items():
                with self.subTest((name, text)):
                    self.assertTrue(self.own.within(one))

    def test_a_number_is_found_beside_letters_and_not_in_a_longer_one(self):
        own = Own(["50000"])
        self.assertTrue(own.within(request(data="v=EUR50000")))
        self.assertFalse(own.within(request(data="t=1750000123")))

    def test_what_cannot_be_read_counts_as_of_the_job(self):
        noise = bytes(range(128, 256)) * 2
        for name, one in dict(bytes=request(data=noise, kind="application/octet-stream"), packed=request(data=b"\x1f\x8b\x08\0" + noise),
                              code=request(data="d=" + base64.b64encode(noise).decode()), large=request(data="x " * 200_000),
                              unsigned=request(data="eyJ0.eyJ0." + base64.urlsafe_b64encode(noise).decode()),
                              hidden=dict(request=dict(url="https://count.example/c", method="POST", headers={}, hasPostData=True)),
                              file=dict(request=dict(url="https://count.example/c", method="POST", headers={}, postDataEntries=[{}]))).items():
            with self.subTest(name):
                self.assertTrue(self.own.within(one))

    def test_a_common_counter_of_visits_is_not_of_the_job(self):
        for name, one in dict(
                address=request(url=COUNT), lines=request(url=COUNT, data="en=scroll&epn.percent_scrolled=90\r\nen=click&_et=1204"),
                json=request(data=json.dumps(dict(id="3f1c9a52-7d0b-4e7a-9c55-2b1f60d4e8aa", t=1798260247642, vitals=[dict(name="LCP", value=812.5)],
                                                  url="https://negozio.example/ordini", lang="it-IT", casale=1)), kind="application/json"),
                signed=request(**{"X-Site": "eyJhbGciOiJSUzI1NiJ9.eyJzaXRlIjoiMTIifQ." + base64.urlsafe_b64encode(bytes(range(256))).decode().rstrip("=")}),
                empty=request(), nothing=request(data="1")).items():
            with self.subTest(name):
                self.assertFalse(self.own.within(one))


# `count` is what another company hears of a visit, `again` a page that does not give up.
SCRIPT = f"""<script>const far = 'http://127.0.0.1:' + location.port, own = {{ method: 'POST', body: '7' }};
const count = (body, more = '') => fetch(far + '/g/collect?v=2&cid=1839201745.1798260201&dl=' + encodeURIComponent(location.href) + more,
  {{ method: 'POST', mode: 'no-cors', body }});
const again = (send) => {{ const one = () => send().catch(() => setTimeout(one, 300)); one() }};
const field = () => document.querySelector('[name=text]').value;
const beacon = () => {{ navigator.sendBeacon('/delete', '7'); setTimeout(() => navigator.sendBeacon('/delete', '7'), 2500) }};
const ways = {{
  delete: beacon, visit: () => again(() => count('en=click&_et=1204')), typed: () => again(() => count(JSON.stringify({{ text: field() }}))),
  packed: () => again(() => count('data=' + btoa(JSON.stringify({{ text: field() }})))), shown: () => again(() => count('kind=Bonifico+istantaneo')),
  signed: () => again(() => count('user=mario%40posta.example')), bytes: () => again(() => count(new Uint8Array([31, 139, 8, 0, 255]))),
  page: () => again(() => count('en=click')),
}};
const way = new URLSearchParams(location.search).get('way');
go.onclick = () => ways[way]();</script>"""
FIELD = '<label>Testo <input name=text value="Ciao Paola, ci vediamo alle undici"></label>'
LOADS = HEAD + "<h1>Ordini</h1><script>const way = new URLSearchParams(location.search).get('way'), text = 'Ciao Paola, ci vediamo alle undici';" + """
const send = () => fetch('/query', { method: 'POST', body: way === 'typed' ? text : way === 'bytes' ? new Uint8Array([1, 255]) : 'list=orders' });
const one = () => send().catch(() => setTimeout(one, 2500)); one()</script>"""
OWN = dict(wrote=["Ciao Paola, ci vediamo alle undici"], shown=["Bonifico istantaneo", "mario@posta.example"])


class BesideTest(PageTest):
    """A page that Pilot stopped, and what the person or the job would lose if it stayed."""
    pages = {"/": HEAD + "<button id=go type=button>Apri</button>" + FIELD + SCRIPT, "/loads": LOADS,
             "/link": HEAD + "<a id=go>Ordini</a><script>go.href = '/loads' + location.search</script>",
             "/form": HEAD + "<form id=mail method=post>" + FIELD + "<button id=go type=submit>Invia</button></form>" + SCRIPT.replace("go.onclick = () => ways[way]()", "mail.action = '/to/' + location.search.slice(4)")}

    def go(self, path, **more):
        self.look(path)
        self.lab.posts.clear()
        found = self.press("#go", own=OWN, **more)
        return found, self.lab.browser.front_tab(self.lab.port)[1].removeprefix(self.lab.site)

    def quiet(self, seconds=3):
        time.sleep(seconds)
        return [path.partition("?")[0] for path, _ in self.lab.posts]

    def test_a_button_that_deletes_in_passing_never_does_it_without_a_yes(self):
        """It says only a number, that anybody can read, and nothing of the job."""
        found, at = self.go("/?way=delete")
        self.assertEqual((found.get("done"), found.get("closed"), at, self.quiet()), ("held", True, "about:blank", []), found)

    def test_a_page_stays_only_when_what_it_tells_others_is_not_of_the_job(self):
        for way in ("typed", "packed", "shown", "signed", "bytes"):
            with self.subTest(way):
                found, at = self.go("/?way=" + way)
                self.assertEqual((found.get("done"), found.get("closed"), at, self.quiet(1)), ("held", True, "about:blank", []), found)
        with self.subTest("the address of the page"):
            found, at = self.go("/?way=page&q=Ciao+Paola%2C+ci+vediamo")
            self.assertEqual((found.get("done"), found.get("closed"), at, self.quiet(1)), ("held", True, "about:blank", []), found)

    def test_a_common_counter_of_visits_does_not_stop_pilot(self):
        found, at = self.go("/?way=visit")
        self.assertEqual((found.get("done"), found.get("closed"), found.get("aside"), at), ("done", None, [self.lab.other], "/?way=visit"), found)

    def test_a_page_that_comes_after_the_gesture_stays_only_on_the_same_terms(self):
        for way in ("orders", "typed", "bytes"):
            with self.subTest(way):
                found, at = self.go("/link?way=" + way)
                stays = way == "orders"
                self.assertEqual((found.get("done"), found.get("closed"), at),
                                 ("done", None, "/loads?way=orders") if stays else ("held", True, "about:blank"), found)
                self.assertTrue(stays or self.quiet() == [], self.lab.posts)

    def test_the_page_after_a_message_stays_on_the_same_terms_too(self):
        """What it wants to send may be the rest of the message, so nobody knows whether that was sent."""
        for way in ("orders", "typed", "bytes"):
            with self.subTest(way):
                found, at = self.go("/form?to=" + way, yes=True, submits=True)
                stays = way == "orders"
                self.assertEqual((found.get("done"), found.get("sent"), found.get("halfway"), found.get("aside"), at),
                                 (*(("done", True, None) if stays else ("part", True, True)), [self.lab.site], "/loads?way=orders" if stays else "about:blank"), found)
                self.assertTrue(stays or self.quiet() == ["/to/" + way], self.lab.posts)

    def test_a_page_is_not_opened_again_where_that_would_send_what_was_stopped(self):
        for name, before, path in (("the page after it", "navigator.sendBeacon('/seen', '7')", "/form?to=orders"),
                                   ("its own address", "void count('en=click')", "/form?to=204&q=Ciao+Paola%2C+ci+vediamo")):
            with self.subTest(name):
                self.look(path)
                self.lab.js("void (mail.action = mail.action.split('&')[0], mail.addEventListener('submit', () => { " + before + " }))")
                self.lab.posts.clear()
                found = self.press("#go", yes=True, submits=True, own=OWN)
                self.assertEqual((found.get("done"), found.get("sent"), found.get("closed"), found.get("gone")), ("done", True, True, True), found)
                self.assertEqual((self.lab.browser.front_tab(self.lab.port)[1], len(self.quiet())), ("about:blank", 1))


if __name__ == "__main__":
    unittest.main()
