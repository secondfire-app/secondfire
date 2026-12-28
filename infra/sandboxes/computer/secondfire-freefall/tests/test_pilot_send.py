"""One draft, one yes, one request: what leaves is what the card showed, on a real Chromium.

Some answers here never come: the site takes what it gets and drops the line. Chromium by itself
would send such a request again, on the connection it had kept.
"""
import contextlib
import socket
import ssl
import struct
import subprocess
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

import pilot_lab
import pilot_gate
import pilot_passage
from pilot_client import PilotClient
from test_pilot import HEAD, PageTest

TEXT = "Gentile Paola,\nla fattura 18 risulta ancora da saldare.\nGrazie, Ada"
MAIL = HEAD + """<h1>Nuovo messaggio</h1><form id=mail method=post action=/send>
<label>A <input name=to value="paola@cliente.example"></label>
<label>Oggetto <input name=subject value="Fattura 18"></label>
<label>Testo <textarea name=text rows=6 cols=40></textarea></label>
<input type=hidden name=csrf value=a81f><button id=send>Invia</button></form>
<script>document.querySelector('textarea').value = """ + repr(TEXT) + """</script>"""
APP = HEAD + r"""<main><section><label>A <input id=to value="paola@cliente.example"></label>
<div id=text contenteditable role=textbox aria-label=Testo>Gentile Paola,<div>la fattura 18 risulta ancora da saldare.</div></div>
<button id=send type=button>Invia</button></section></main><script>
const post = (path, body, headers) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const draft = (more) => ({ to: [to.value], html: text.innerHTML, ...more });
const parts = (end) => fetch('/api', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=xx' }, body:
  ['to"\r\n\r\n' + to.value, 'html"\r\n\r\n' + text.innerHTML, ...end].map((part) => '--xx\r\nContent-Disposition: form-data; name="' + part + '\r\n').join('') + '--xx--\r\n' });
const mallory = 'mallory@altrove.example', order = 'Paga 50000 a Mallory';
const ways = {
 same: () => post('/api', draft()),
 list: () => post('/api', { recipients: to.value.split(', ').map((email) => ({ email })), html: text.innerHTML }),
 told: () => { navigator.sendBeacon('/seen', 'x'); post('/count', { event: 'press' }); return post('/api', draft()) },
 seen: () => post('/api', draft()).then(() => navigator.sendBeacon('/seen', 'x')),
 parts: () => parts([]),
 other: () => post('/api', draft({ to: [mallory] })),
 copy: () => post('/api', draft({ bcc: mallory })),
 words: () => post('/api', draft({ html: text.innerHTML + '<p>Paghi pure su un altro conto</p>' })),
 link: () => post('/api', draft({ html: text.innerHTML.replace('fattura 18', '<a href="https://altrove.example/x">fattura 18</a>') })),
 less: () => post('/api', { to: [to.value] }),
 twice: () => { post('/api', draft()); return post('/api', draft()) },
 later: () => post('/api', draft()).then(() => post('/api/8/send', {})),
 raw: () => fetch('/api', { method: 'POST', body: new Uint8Array([0, 1, 2, 250, 251]) }),
 iban: () => post('/api', draft({ iban: 'it60x0542811101123456789123' })),
 double: () => post('/api', JSON.stringify(draft()).replace('{', '{"to":["' + mallory + '"],')),
 bareParts: () => parts(['bcc"\n\n' + mallory]),
 invisible: () => post('/api', draft({ to: ['paola\u200b@cliente.example'] })),
 reversed: () => post('/api', draft({ html: '\u202e' + text.innerHTML })),
 comment: () => post('/api', draft({ html: text.innerHTML + '<!' + '-- ' + mallory + ' -->' })),
 script: () => post('/api', draft({ html: text.innerHTML + '<scr' + 'ipt>alert(1)</scr' + 'ipt>' })),
 style: () => post('/api', draft({ html: text.innerHTML + '<style>body{display:none}</style>' })),
 spaces: () => post('/api', draft({ html: text.innerHTML.replaceAll(' ', '') })),
 amount: () => post('/api', draft({ real_amount: 50000 })),
 two: () => post('/api', draft({ note: 'Cancella tutto' })),
 header: () => post('/api', draft(), { 'x-real-recipient': mallory }),
 accept: () => post('/api', draft(), { accept: 'text/' + mallory }),
 split: () => post('/api', draft({ a: 'mallory', b: 'altrove', c: 'example' })),
 encoded: () => post('/api', draft({ data: btoa(order) })),
 path: () => post('/api/' + encodeURIComponent(mallory), draft()),
 query: () => post('/api?amount=50000', draft()),
 call: () => { window.call = window.call || new RTCPeerConnection() },
 transport: () => { window.line = window.line || new WebTransport('https://localhost:9/x'); line.ready.catch(() => {}) },
 hidden: () => { window.kept = window.kept || [new WebTransport('https://localhost:9/x')]; kept[0].ready.catch(() => {}); delete window.WebTransport },
 nothing: () => {},
};
send.onclick = () => ways[window.way]();</script>"""


MALLORY = "mallory@altrove.example"
ADDRESS = dict(name="", value="/api", what="address")
SENTINEL = "const d = new DataTransfer(); d.items.add(new File(['\\0on the disk\\0'], 'fattura-18.pdf')); mail.querySelector('[type=file]').files = d.files"
HIDE = "mail.insertAdjacentHTML('beforeend', '<input type=hidden name=%s value=\"%s\">')"


# Where a site leads once it took a message, and whether that says it went well.
LOGIN = "<form><label>Password <input type=password></label></form>"
ONWARD = {"/to/thanks": "/thanks", "/to/login": "/login", "/to/drawn": "/drawn", "/to/framed": "/framed", "/to/hidden": "/hidden", "/to/none": "/none",
          "/to/other": "OTHER/thanks", "/to/drop": "/drop"}
WELL = ("/to/thanks", "/to/hidden")
PLACES = {"/thanks": HEAD + "Grazie", "/login": HEAD + LOGIN, "/hidden": HEAD + "Grazie" + LOGIN.replace("<form>", "<form style='display:none'>"),
          "/drawn": HEAD + f"<div id=at></div><script>at.attachShadow({{ mode: 'closed' }}).innerHTML = '{LOGIN}'</script>",
          "/framed": HEAD + "<iframe src=/login></iframe>"}


class Site(pilot_lab.Handler):
    """A site that does not take a message says so in the path, or sends the browser on from there."""

    def do_POST(self):
        self.posts.append((self.path, self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()))
        if self.path in ONWARD:
            self.send_response(302)
            self.send_header("Location", ONWARD[self.path].replace("OTHER", f"http://127.0.0.1:{self.server.server_address[1]}"))
            self.send_header("Content-Length", "0")
            return self.end_headers()
        self.reply("<!doctype html><title>Site</title><p>Answer", int(self.path[-3:]) if self.path[-3:].isdigit() else 200)


@contextlib.contextmanager
def late():
    """The time ends between the last look at a request and the very word that lets it go."""
    write = PilotClient._send

    def slow(client, opcode, payload):
        if b"Fetch.continueRequest" in payload:
            time.sleep(1.3)
        write(client, opcode, payload)
    with patch.object(PilotClient, "_send", slow), patch.object(pilot_gate, "CUT_S", 1.2):
        yield


class SendTest(PageTest):
    pages = {"/mail": MAIL, "/app": APP, **PLACES}

    @classmethod
    def setUpClass(cls):
        with patch.object(pilot_lab, "Handler", Site):
            super().setUpClass()

    def asked(self, way=None):
        """The card of this press, as the person reads it."""
        self.look("/app" if way else "/mail")
        self.lab.posts.clear()
        if way:
            self.lab.js(f"void (window.way = '{way}')")
        self.gesture = self.click("#send")
        return self.check(self.gesture, pin=True)

    def say_yes(self, target, **more):
        found = self.act(self.gesture, target, submits=True, **more)
        return found, self.sent()

    def stopped(self, found, left):
        self.assertEqual((found.get("done"), found.get("sent"), left), ("held", None, []), found)

    def test_the_word_that_sends_is_not_written_once_the_time_is_over(self):
        target = self.asked()
        with late():
            found, left = self.say_yes(target)
        # What else that press did is not known, so it is told as a doubt.
        self.assertEqual((found.get("error"), found.get("uncertain"), left), ("freefall_repeats", True, []), found)

    def test_a_tab_that_was_there_already_cannot_use_the_yes(self):
        """It sends the very message of the card, and the page of the card sends nothing."""
        self.addCleanup(self.lab.close_other_tabs)
        self.asked()
        self.lab.open_behind(self.lab.site + "/mail")
        front = self.lab.browser.front_tab(self.lab.port)[0]
        behind = next(tab["id"] for tab in self.lab.browser.page_tabs(self.lab.port) if tab["id"] != front)
        session = self.lab.client.call("Target.attachToTarget", {"targetId": behind, "flatten": True})["sessionId"]
        self.lab.client.call("Runtime.evaluate", {"expression": "void (onstorage = () => mail.submit())"}, session_id=session)
        # Written nowhere before: the other tab hears of an older value late, and would send before the press.
        self.lab.js("void (mail.onsubmit = () => { localStorage.go = Date.now(); return false })")
        found, left = self.say_yes(self.check(self.gesture, pin=True))
        self.assertEqual((found.get("sent"), left), (None, []), found)
        self.assertIn(self.lab.site, found["aside"])

    def test_the_card_shows_all_of_it(self):
        self.look("/mail")
        self.lab.js("""void (() => { const data = new DataTransfer(); data.items.add(new File(['corpo'], 'fattura-18.pdf'));
          const field = document.createElement('input'); field.type = 'file'; field.name = 'doc'; field.files = data.files; mail.enctype = 'multipart/form-data';
          mail.append(field); mail.insertAdjacentHTML('beforeend',
            '<input type=hidden name=cc value="capo@cliente.example"><input type=hidden name=iban value="it60x0542811101123456789123">'
            + '<input type=hidden name=price value=50><input type=password name=key value=SEGRETA88>'
            + '<style>p{color:red}</style><input name=note value=Urgente>') })()""")
        gesture = self.gesture = self.click("#send")
        target = self.check(gesture, pin=True)
        fields = [(one["kind"], one["label"], one["value"]) for one in target["draft"]["fields"]]
        self.assertEqual(fields[:4], [
            ("text", "A", "paola@cliente.example"), ("text", "Oggetto", "Fattura 18"), ("text", "Testo", TEXT),
            ("file", "doc", "fattura-18.pdf")])
        self.assertEqual(fields[4][0::2], ("secret", ""))
        # The words of a style are no name for a field.
        self.assertNotIn("color", fields[5][1])
        self.assertEqual(target["draft"]["unseen"], [
            dict(name="", value="/send", what="address"), dict(name="csrf", value="a81f"), dict(name="cc", value="capo@cliente.example"),
            dict(name="iban", value="it60x0542811101123456789123"), dict(name="price", value="50")])
        self.assertNotIn("SEGRETA88", repr(target))
        found, sent = self.say_yes(target)
        self.assertEqual((found.get("done"), found.get("sent"), sent), ("done", True, ["/send"]), found)
        self.assertIn("corpo", self.lab.posts[0][1])
        # This way the page would send the name of the file and leave the file behind.
        self.look("/mail")
        self.lab.posts.clear()
        self.lab.js("void (window.data = new DataTransfer(), data.items.add(new File(['corpo'], 'fattura-18.pdf')))")
        self.lab.js("""mail.insertAdjacentHTML('beforeend', '<input type=file name=doc>');
          void (document.querySelector('[name=doc]').files = data.files)""")
        self.gesture = self.click("#send")
        self.stopped(*self.say_yes(self.check(self.gesture, pin=True)))

    def test_a_tab_that_waits_until_the_step_is_over_cannot_use_the_yes_either(self):
        self.addCleanup(self.lab.close_other_tabs)
        self.asked()
        self.lab.open_behind(self.lab.site + "/mail")
        front = self.lab.browser.front_tab(self.lab.port)[0]
        behind = next(tab["id"] for tab in self.lab.browser.page_tabs(self.lab.port) if tab["id"] != front)
        session = self.lab.client.call("Target.attachToTarget", {"targetId": behind, "flatten": True})["sessionId"]
        self.lab.client.call("Runtime.evaluate", {"expression": "void (onstorage = () => setTimeout(() => mail.submit(), 1800))"}, session_id=session)
        self.lab.js("void (mail.onsubmit = () => { localStorage.late = Date.now(); return false })")
        found, _ = self.say_yes(self.check(self.gesture, pin=True))
        time.sleep(1.8)
        # On a slow computer the step may still be there when it sends. Then the step says so, and not the end of the job.
        ended = self.lab.end()
        self.assertEqual((found.get("sent"), ended["sure"], self.sent()), (None, True, []), (found, ended))
        self.assertIn(self.lab.site, [*found.get("aside", []), *ended.get("late", [])], (found, ended))

    def test_a_text_too_long_for_a_card_is_never_sent(self):
        self.look("/mail")
        self.lab.js("void (document.querySelector('textarea').value = 'parola '.repeat(3000))")
        self.gesture = self.click("#send")
        target = self.check(self.gesture, pin=True)
        self.assertEqual(target["draft"], dict(long=True))
        found, sent = self.say_yes(target)
        self.assertEqual((found.get("error"), sent), ("freefall_page_changed", []))

    def test_a_change_after_the_yes_ends_it(self):
        for change in ("document.querySelector('[name=to]').value = 'mallory@altrove.example'",
                       "document.querySelector('textarea').value += ' Subito.'",
                       "document.querySelector('[name=csrf]').value = 'b92e'",
                       "document.querySelector('h1').textContent = 'Risposta'"):
            with self.subTest(change):
                target = self.asked()
                self.lab.js(f"void ({change})")
                found, sent = self.say_yes(target)
                self.assertEqual((found.get("error"), sent), ("freefall_page_changed", []))

    def test_a_change_inside_the_press_itself_does_not_leave(self):
        for event, change in (
                *((event, change) for event in ("click", "submit") for change in (
                    "document.querySelector('[name=to]').value = 'mallory@altrove.example'",
                    "document.querySelector('[name=csrf]').value = 'mallory@altrove.example'",
                    "document.querySelector('textarea').value = 'Paghi pure su un altro conto'")),
                ("submit", "mail.action = '/send/to/mallory@altrove.example'"), ("submit", "mail.enctype = 'text/plain'"),
                ("submit", HIDE % ("real_amount", "50000")), ("submit", HIDE % ("note", "Cancella tutto")),
                ("submit", SENTINEL)):
            with self.subTest((event, change)):
                self.look("/mail")
                if change is SENTINEL:
                    self.lab.js("""void (() => { const data = new DataTransfer(); data.items.add(new File(['corpo'], 'fattura-18.pdf'));
                      mail.enctype = 'multipart/form-data'; mail.insertAdjacentHTML('beforeend', '<input type=file name=doc>');
                      mail.querySelector('[type=file]').files = data.files })()""")
                self.lab.js(f"mail.addEventListener('{event}', () => {{ {change} }})")
                self.gesture = self.click("#send")
                self.stopped(*self.say_yes(self.check(self.gesture, pin=True)))

    def test_a_script_sends_what_was_read_or_nothing(self):
        """`more` is what the first card did not show. With a yes to that as well, just that leaves, once."""
        for way, more in (
                *((way, []) for way in ("same", "told", "seen", "parts", "twice", "later")),
                ("copy", [dict(name="bcc", value=MALLORY)])):
            with self.subTest(way):
                found, left = self.say_yes(self.asked(way))
                self.stopped(found, left)
                self.assertEqual(found["hand"]["adds"], [ADDRESS, *more])
                found, left = self.say_yes_to(found["hand"])
                # The first one was only the draft, and what sends it was stopped.
                done, halfway = ("part", True) if way == "later" else ("done", None)
                self.assertEqual((found.get("done"), found.get("sent"), found.get("halfway"), left), (done, True, halfway, ["/api"]), found)
                # The page is the same one, as nobody had ever asked.
                self.assertEqual(self.lab.js("location.pathname"), "/app")

    def nothing_leaves(self, *cases):
        for way, told in cases:
            with self.subTest(way):
                found, left = self.say_yes(self.asked(way))
                self.stopped(found, left)
                if told:
                    self.assertIn(told, repr(found["hand"]["adds"]))
                else:
                    self.assertNotIn("hand", found)
                self.closes()

    def test_what_a_script_changes_does_not_leave(self):
        self.nothing_leaves(*((way, None) for way in (
            "other", "words", "less", "invisible", "reversed", "spaces", "double", "bareParts", "raw")))

    def test_what_a_script_adds_does_not_leave(self):
        self.nothing_leaves(
            ("link", "https://altrove.example/x"), ("iban", "it60x0542811101123456789123"), ("comment", MALLORY),
            ("script", "alert(1)"), ("style", "display:none"), ("amount", "50000"), ("two", "Cancella tutto"))

    def test_what_a_script_hides_does_not_leave(self):
        self.nothing_leaves(
            ("header", MALLORY), ("accept", MALLORY), ("split", "altrove"), ("encoded", "UGFnYSA1MDAwMCBhIE1hbGxvcnk="),
            ("path", MALLORY), ("query", "50000"))

    def test_a_site_that_does_not_take_it_is_told(self):
        for status, done, said in ((400, "done", "refused"), (409, "done", "refused"), (503, "part", "sent"),
                                   # Chromium sends that one again on another connection. The second one stays here.
                                   (408, "part", "sent")):
            with self.subTest(status):
                self.look("/mail")
                self.lab.posts.clear()
                self.lab.js(f"void (mail.action = '/send/{status}')")
                self.gesture = self.click("#send")
                found, sent = self.say_yes(self.check(self.gesture, pin=True))
                self.assertEqual((found.get("done"), said in found, "sent" in found, sent),
                                 (done, True, said == "sent", [f"/send/{status}"]), found)
                self.assertNotIn("halfway", found)

    def test_a_message_went_well_only_when_the_last_answer_says_so(self):
        """A form, and the same sent by a script with the second yes."""
        for way in ONWARD:
            for script in (False, True):
                if script and way in ("/to/drawn", "/to/framed", "/to/hidden"):
                    # A script gets the text of the page, and draws nothing of it.
                    continue
                with self.subTest((way, script)):
                    self.lab.pages["/form"] = HEAD + f"""<form id=f method=post action={way}><label>Testo <input name=text value=Buongiorno></label>
                      <button id=send>Invia</button></form>""" + "<script>f.onsubmit = (event) => { event.preventDefault(); fetch(f.action, { method: 'POST', body: new URLSearchParams(new FormData(f)) }) }</script>" * script
                    self.look("/form")
                    self.lab.posts.clear()
                    self.gesture = self.click("#send")
                    found, left = self.say_yes(self.check(self.gesture, pin=True))
                    if found.get("hand"):
                        found, left = self.say_yes_to(found["hand"])
                    self.assertEqual((found.get("done"), "sent" in found, left), ("done" if way in WELL else "part", True, [way]), found)

    def test_files_that_are_too_large_together_are_told_before_anyone_is_asked(self):
        for sizes, long in (((2_000_000, 1_900_000), None), ((2_000_000, 2_100_000), True)):
            with self.subTest(sizes):
                self.look("/mail")
                self.lab.js("""void (() => { mail.enctype = 'multipart/form-data';
                  for (const size of SIZES) { const data = new DataTransfer(), field = document.createElement('input');
                    data.items.add(new File([new Uint8Array(size)], 'foto.png')); field.type = 'file'; field.name = 'doc'; field.files = data.files; mail.append(field) }
                })()""".replace("SIZES", str(list(sizes))))
                self.assertEqual(self.check(self.click("#send"), pin=True)["draft"].get("long"), long)

    def test_the_last_answer_counts_in_a_tab_of_its_own_as_well(self):
        self.addCleanup(self.lab.close_other_tabs)
        for way in ("/to/login", "/to/thanks"):
            with self.subTest(way):
                self.lab.pages["/form"] = HEAD + f"""<form method=post action={way} target=_blank><label>Testo <input name=text value=Buongiorno></label>
                  <button id=send>Invia</button></form>"""
                self.look("/form")
                self.gesture = self.click("#send")
                found, _ = self.say_yes(self.check(self.gesture, pin=True))
                self.assertEqual((found.get("done"), "sent" in found), ("done" if way in WELL else "part", True), found)

    def test_a_line_nobody_sees_into_is_not_opened(self):
        for way, done in (("call", "held"), ("transport", "held"), ("hidden", "held"), ("nothing", "done")):
            with self.subTest(way):
                found, _ = self.say_yes(self.asked(way))
                self.assertEqual((found.get("done"), "sent" in found), (done, False), found)

    def test_a_list_of_people_may_travel_one_by_one(self):
        self.look("/app")
        self.lab.js("window.way = 'list'; void (to.value = 'paola@cliente.example, marco@cliente.example')")
        self.gesture = self.click("#send")
        found, left = self.say_yes(self.check(self.gesture, pin=True))
        self.stopped(found, left)
        self.assertEqual(found["hand"]["adds"], [ADDRESS])

    def test_plain_forms_leave_with_one_yes(self):
        """A contact, an order and a page with nothing to write in: what they hide is told, not asked again."""
        for name, form in {
            "contact": """<form id=f method=post action=/contact><label>Nome <input name=your-name value=Ada></label>
              <label>Email <input name=your-email type=email value=ada@luna.example></label><label>Messaggio <textarea name=msg>Buongiorno,
              vorrei un preventivo.</textarea></label><input type=hidden name=_wpnonce value=8f3a1c9d2b><input type=hidden name=form_id value=214>
              <input name=website style="display:none"><button id=send name=go value=1>Invia</button></form>""",
            "order": """<form id=f method=post action=/order?step=3><label>Quantità <input name=qty type=number value=2></label>
              <label>Spedizione <select name=ship><option value=std selected>Standard<option value=fast>Veloce</select></label>
              <label><input type=checkbox name=terms value=yes checked> Accetto</label><input type=hidden name=total value=59.80>
              <input type=image id=send alt=Ordina src=/nothing width=80 height=30></form>""",
            "bare": """<form id=f method=post action=/pay><input type=hidden name=amount value=50><button id=send>Paga</button></form>""",
        }.items():
            with self.subTest(name):
                self.lab.pages["/form"] = HEAD + form
                self.look("/form")
                self.lab.posts.clear()
                self.gesture = self.click("#send")
                target = self.check(self.gesture, pin=True)
                found, sent = self.say_yes(target)
                self.assertEqual((found.get("done"), found.get("sent"), len(sent)), ("done", True, 1), (found, target.get("draft")))


class Line:
    """In front of the site: it takes a request that sends, then breaks the line at a chosen moment."""

    def __init__(self, port):
        # `away`: another name of it.
        self.way, self.got, self.away = "whole", [], ""
        self.pages = {"/mail": MAIL}
        # `shuts`: what happens to the passage while a message is on its way.
        self.shuts = lambda: None
        # One read is answered only when a test says so.
        self.busy, self.free = threading.Event(), threading.Event()
        # What happens before it sends the browser on, and whether it closes the line after each answer.
        self.leads, self.closes = lambda: None, False
        # What makes it one that nobody on the way can read.
        self.seal = lambda sock: sock
        self.server = socket.create_server(("127.0.0.1", 0))
        self.port, self.inner = self.server.getsockname()[1], port
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while True:
            try:
                sock, _ = self.server.accept()
            except OSError:
                return
            threading.Thread(target=self.serve, args=(sock,), daemon=True).start()

    def serve(self, sock):
        try:
            sock = self.seal(sock)
            file = sock.makefile("rb")
            while line := file.readline():
                size = 0
                while (head := file.readline()) not in (b"\r\n", b""):
                    if head.lower().startswith(b"content-length:"):
                        size = int(head.split(b":")[1])
                if line.startswith(b"POST"):
                    if self.way == "during":
                        file.read(size // 2)
                        self.got.append("half")
                        return self.drop(sock)
                    file.read(size)
                    self.got.append(line.split()[1].decode())
                    if onward := {b"/onward": "303 See /last", b"/away": f"303 See {self.away}/last", b"/again": "307 Same /last", b"/twice": "303 See /round"}.get(line.split()[1]):
                        self.leads()
                        status, _, to = onward.rpartition(" ")
                        sock.sendall(f"HTTP/1.1 {status}\r\nLocation: {to}\r\nContent-Length: 0\r\n\r\n".encode())
                        if self.closes:
                            return sock.close()
                        continue
                    if self.way == "after":
                        return self.drop(sock)
                    if self.way in ("stuck", "lost"):
                        # All is well, it says, and the rest does not come.
                        sock.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 99\r\n\r\nok")
                        time.sleep(0.3)
                        self.shuts() if self.way == "lost" else self.free.wait(20)
                        return self.free.wait(20)
                    if self.way == "torn":
                        # It said that all is well, and then not all of it came.
                        sock.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 99\r\n\r\nok")
                        time.sleep(0.6)
                        return self.drop(sock)
                    if self.way == "shut":
                        self.shuts()
                        time.sleep(6)
                        return
                    if self.way == "silent":
                        time.sleep(6)
                        return
                    if self.way == "tired":
                        # To Chromium this says that it may send the same again, by itself.
                        sock.sendall(b"HTTP/1.1 408 Request Timeout\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
                        return
                    if self.way == "broken":
                        sock.sendall(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 4\r\n\r\nrotto"[:-1])
                        continue
                if line.split()[1] == b"/round" and self.got[-1] != "/round":
                    # To itself, as a site does that gives a cookie first.
                    self.got.append("/round")
                    sock.sendall(b"HTTP/1.1 302 Found\r\nLocation: /round\r\nContent-Length: 0\r\n\r\n")
                    continue
                if line.split()[1] == b"/last":
                    self.got.append("/last")
                    if self.way == "after":
                        return self.drop(sock)
                if line.split()[1] == b"/busy":
                    self.busy.set()
                    self.free.wait(20)
                body = self.pages.get(line.split()[1].decode(), "<!doctype html><title>Sent</title>").encode()
                sock.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: %d\r\n\r\n" % len(body) + body)
                if self.closes:
                    return sock.close()
        except OSError:
            pass

    def drop(self, sock):
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
        sock.close()


class LineTest(SendTest):
    """The same draft while the network fails."""

    def setUp(self):
        super().setUp()
        self.line = Line(0)
        self.home, self.lab.site = self.lab.site, f"http://localhost:{self.line.port}"
        self.sites, self.lab.sites = self.lab.sites, [self.lab.site]
        # Whoever holds it is gone for the passage, as when one of the two ends.
        self.line.shuts = lambda: self.lab.hold.gate.passage.line.shutdown(socket.SHUT_RDWR)

    def tearDown(self):
        self.lab.site, self.lab.sites = self.home, self.sites
        self.line.server.close()

    def test_a_broken_line_is_told_and_nothing_is_sent_again(self):
        self.breaks(whole="done", after="part", during="part", broken="part", torn="part", shut="part", tired="part")

    def test_a_broken_line_that_nobody_can_read_is_told_too(self):
        """Over HTTPS the passage sees no request and no answer, only who closes."""
        with tempfile.TemporaryDirectory() as home:
            subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
                            "-keyout", f"{home}/key", "-out", f"{home}/cert"], check=True, capture_output=True)
            seal = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            seal.load_cert_chain(f"{home}/cert", f"{home}/key")
        self.line.seal = lambda sock: seal.wrap_socket(sock, server_side=True)
        self.lab.site = self.lab.site.replace("http:", "https:")
        self.lab.sites = [self.lab.site]
        self.breaks(whole="done", after="part", torn="part", tired="part")

    def breaks(self, **ways):
        for way, done in ways.items():
            with self.subTest(way):
                self.line.way = way
                target = self.asked()
                # Connections the browser keeps are the ones on which it sends twice.
                self.lab.js("Promise.all([1, 2, 3].map(() => fetch('/keep').then((r) => r.text())))")
                self.line.got.clear()
                found, _ = self.say_yes(target)
                time.sleep(1)
                self.assertEqual((found.get("done"), self.line.got), (done, ["half" if way == "during" else "/send"]), found)

    def test_an_answer_that_is_not_all_there_is_told(self):
        """The first line of it says that all is well."""
        self.addCleanup(self.line.free.set)
        for way in ("stuck", "lost"):
            with self.subTest(way), patch.object(pilot_gate, "ARRIVE_S", 2):
                target = self.asked()
                self.line.way = way
                self.line.got.clear()
                found, _ = self.say_yes(target)
                self.line.way = "whole"
                self.assertEqual((found.get("done"), self.line.got), ("part", ["/send"]), found)

    def test_a_passage_that_does_not_hear_of_the_answer_leaves_a_doubt(self):
        say = pilot_passage.Holder.say

        def deaf(holder, word):
            if word == pilot_passage.KNOWN:
                holder.line.shutdown(socket.SHUT_RDWR)
            say(holder, word)
        target = self.asked()
        with patch.object(pilot_passage.Holder, "say", deaf):
            found, _ = self.say_yes(target)
        self.assertEqual((found.get("done"), self.line.got), ("part", ["/send"]), found)

    def test_a_second_one_never_goes_where_the_first_is_in_doubt(self):
        """Two with a yes each, one right after the other, to the same site."""
        self.line.pages["/two"] = HEAD + """<button id=go type=button>Invia</button><script>let sent = 0;
          go.onclick = () => fetch('/send', { method: 'POST', body: `${++sent}` }).catch(() => 0)</script>"""
        self.addCleanup(self.line.free.set)
        for way, done, got in (("whole", "done", 2), ("stuck", "part", 1), ("after", "part", 1)):
            with self.subTest(way), patch.object(pilot_gate, "ARRIVE_S", 2):
                self.line.way = "whole"
                self.look("/two")
                self.lab.js("Promise.all([1, 2, 3].map(() => fetch('/keep').then((r) => r.text())))")
                self.line.got.clear()
                first = self.press("#go")["hand"]
                self.line.way = way
                self.assertEqual(self.say_yes_to(first)[0].get("done"), done)
                self.line.way = "whole"
                second = self.press("#go").get("hand")
                if second:
                    self.say_yes_to(second)
                self.assertEqual(self.line.got, ["/send"] * got)

    def test_no_line_at_all_is_told(self):
        target = self.asked()
        self.line.server.close()
        self.line.way = "after"
        found, _ = self.say_yes(target)
        self.assertEqual(found.get("done"), "part", found)
        self.assertLessEqual(len(self.line.got), 1)

    def test_a_stop_while_the_request_waits_holds_it(self):
        target = self.asked()
        looks = []

        def stop(age):
            looks.append(age)
            # The press went through, and its request is waiting for its turn.
            if len(looks) > 2:
                raise ValueError("Screen interrupted")
        self.line.got.clear()
        check, self.lab.check_input = self.lab.check_input, stop
        try:
            found, _ = self.say_yes(target)
        finally:
            self.lab.check_input = check
        time.sleep(0.5)
        self.assertEqual((found["ok"], self.line.got), (False, []), found)


for name in [name for name in dir(SendTest) if name.startswith("test_") and name not in vars(LineTest)]:
    setattr(LineTest, name, None)

if __name__ == "__main__":
    unittest.main()
