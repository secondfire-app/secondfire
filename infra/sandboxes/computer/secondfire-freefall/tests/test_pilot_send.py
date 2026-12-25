"""One draft, one yes, one request: what leaves is what the card showed, on a real Chromium.

Some answers here never come: the site takes what it gets and drops the line. Chromium by itself
would send such a request again, on the connection it had kept.
"""
import socket
import struct
import threading
import time
import unittest

from test_pilot import HEAD, PageTest

TEXT = "Gentile Paola,\nla fattura 18 risulta ancora da saldare.\nGrazie, Ada"
MAIL = HEAD + """<h1>Nuovo messaggio</h1><form id=mail method=post action=/send>
<label>A <input name=to value="paola@cliente.example"></label>
<label>Oggetto <input name=subject value="Fattura 18"></label>
<label>Testo <textarea name=text rows=6 cols=40></textarea></label>
<input type=hidden name=csrf value=a81f><button id=send>Invia</button></form>
<script>document.querySelector('textarea').value = """ + repr(TEXT) + """</script>"""
APP = HEAD + """<main><section><label>A <input id=to value="paola@cliente.example"></label>
<div id=text contenteditable role=textbox aria-label=Testo>Gentile Paola,<div>la fattura 18 risulta ancora da saldare.</div></div>
<button id=send type=button>Invia</button></section></main><script>
const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const draft = () => ({ to: [to.value], html: text.innerHTML });
const ways = {
 same: () => post('/api', draft()),
 list: () => post('/api', { recipients: to.value.split(', ').map((email) => ({ email })), html: text.innerHTML }),
 told: () => { navigator.sendBeacon('/seen', 'x'); post('/count', { event: 'press' }); return post('/api', draft()) },
 other: () => post('/api', { ...draft(), to: ['mallory@altrove.example'] }),
 copy: () => post('/api', { ...draft(), bcc: 'mallory@altrove.example' }),
 words: () => post('/api', { ...draft(), html: text.innerHTML + '<p>Paghi pure su un altro conto</p>' }),
 link: () => post('/api', { ...draft(), html: text.innerHTML.replace('fattura 18', '<a href="https://altrove.example/x">fattura 18</a>') }),
 less: () => post('/api', { to: [to.value] }),
 twice: () => { post('/api', draft()); return post('/api', draft()) },
 raw: () => fetch('/api', { method: 'POST', body: new Uint8Array([0, 1, 2, 250, 251]) }),
 socket: () => new Promise((done) => { const s = new WebSocket(location.href.replace('http', 'ws') + 'x'); s.onopen = () => { s.send('ciao'); done() } }),
 nothing: () => {},
};
send.onclick = () => ways[window.way]();</script>"""


class SendTest(PageTest):
    pages = {"/mail": MAIL, "/app": APP}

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

    def test_the_card_shows_all_of_it(self):
        self.look("/mail")
        self.lab.js("""void (() => { const data = new DataTransfer(); data.items.add(new File(['corpo'], 'fattura-18.pdf'));
          const field = document.createElement('input'); field.type = 'file'; field.name = 'doc'; field.files = data.files; mail.enctype = 'multipart/form-data';
          mail.append(field); mail.insertAdjacentHTML('beforeend',
            '<input type=hidden name=cc value="capo@cliente.example"><input type=password name=key value=SEGRETA88>') })()""")
        gesture = self.gesture = self.click("#send")
        target = self.check(gesture, pin=True)
        fields = [(one["kind"], one["label"], one["value"]) for one in target["draft"]["fields"]]
        self.assertEqual(fields[:5], [
            ("text", "A", "paola@cliente.example"), ("text", "Oggetto", "Fattura 18"), ("text", "Testo", TEXT),
            ("file", "doc", "fattura-18.pdf"), ("hidden", "cc", "capo@cliente.example")])
        self.assertEqual(fields[5][0::2], ("secret", ""))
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
        found, sent = self.say_yes(self.check(self.gesture, pin=True))
        self.assertEqual((found.get("done"), sent), ("held", []), found)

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
        for change in ("document.querySelector('[name=to]').value = 'mallory@altrove.example'",
                       "document.querySelector('[name=csrf]').value = 'mallory@altrove.example'",
                       "document.querySelector('textarea').value = 'Paghi pure su un altro conto'"):
            for event in ("click", "submit"):
                with self.subTest((change, event)):
                    self.look("/mail")
                    self.lab.js(f"mail.addEventListener('{event}', () => {{ {change} }})")
                    self.gesture = self.click("#send")
                    found, sent = self.say_yes(self.check(self.gesture, pin=True))
                    self.assertEqual((found.get("done"), found.get("sent"), sent), ("held", None, []), found)

    def test_a_script_sends_exactly_the_draft_or_nothing(self):
        for way, done, sent, adds in (
                ("same", "done", ["/api"], None), ("told", "done", ["/api"], None),
                ("other", "held", [], ["mallory@altrove.example"]), ("copy", "held", [], ["mallory@altrove.example"]),
                ("words", "held", [], None), ("link", "held", [], ["https://altrove.example/x"]),
                ("less", "held", [], []), ("raw", "held", [], []), ("twice", "part", ["/api"], None),
                ("nothing", "done", [], None)):
            with self.subTest(way):
                found, left = self.say_yes(self.asked(way))
                self.assertEqual((found.get("done"), left), (done, sent), found)
                self.assertEqual(found.get("sent"), True if sent else None)
                if adds is not None:
                    self.assertEqual(found["differs"], adds)

    def test_a_list_of_people_may_travel_one_by_one(self):
        for value, done in (("paola@cliente.example, marco@cliente.example", "done"),):
            self.look("/app")
            self.lab.js(f"window.way = 'list'; void (to.value = '{value}')")
            self.gesture = self.click("#send")
            found, _ = self.say_yes(self.check(self.gesture, pin=True))
            self.assertEqual(found.get("done"), done, found)

    def test_what_the_page_adds_leaves_only_once_a_person_read_it(self):
        found, sent = self.say_yes(self.asked("copy"))
        self.assertEqual((found["differs"], sent), (["mallory@altrove.example"], []))
        found, sent = self.say_yes(self.asked("copy"), adds=found["differs"])
        self.assertEqual((found["done"], found["sent"], sent), ("done", True, ["/api"]))


class Line:
    """In front of the site: it takes a request that sends, then breaks the line at a chosen moment."""

    def __init__(self, port):
        self.way, self.got = "whole", []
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
        file = sock.makefile("rb")
        try:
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
                    if self.way == "after":
                        return self.drop(sock)
                    if self.way == "silent":
                        time.sleep(6)
                        return
                    if self.way == "broken":
                        sock.sendall(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 4\r\n\r\nrotto"[:-1])
                        continue
                body = (MAIL if line.split()[1] == b"/mail" else "<!doctype html><title>Sent</title>").encode()
                sock.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: %d\r\n\r\n" % len(body) + body)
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

    def tearDown(self):
        self.lab.site, self.lab.sites = self.home, self.sites
        self.line.server.close()

    def test_a_broken_line_is_told_and_nothing_is_sent_again(self):
        for way, done, got in (("whole", "done", ["/send"]), ("after", "part", ["/send"]), ("during", "part", ["half"]),
                               ("broken", "part", ["/send"])):
            with self.subTest(way):
                self.line.way = way
                target = self.asked()
                # Connections the browser keeps are the ones on which it sends twice.
                self.lab.js("Promise.all([1, 2, 3].map(() => fetch('/keep').then((r) => r.text())))")
                self.line.got.clear()
                found, _ = self.say_yes(target)
                time.sleep(1)
                self.assertEqual((found.get("done"), self.line.got), (done, got), found)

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
            if len(looks) > self.after:
                raise ValueError("Screen interrupted")
        for self.after in (2, 3):
            with self.subTest(self.after):
                looks.clear()
                self.line.got.clear()
                check, self.lab.check_input = self.lab.check_input, stop
                try:
                    found, _ = self.say_yes(target)
                finally:
                    self.lab.check_input = check
                time.sleep(0.5)
                self.assertEqual((found["ok"], self.line.got), (False, []), found)
                target = self.asked()


for name in [name for name in dir(SendTest) if name.startswith("test_") and name not in vars(LineTest)]:
    setattr(LineTest, name, None)

if __name__ == "__main__":
    unittest.main()
