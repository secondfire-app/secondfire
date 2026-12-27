"""Invented mail with a sign-in, for the test on the real computer: a login, a draft, one send.

`python3 mail.py ADDRESS PORT KEY PASSWORD CERTIFICATE COMPANY CODE` serves it at that address of this machine, with
its own certificate. One port up is the mail that only a person can enter, which also wants a code, and at COMPANY,
another address of this machine, the company that some sign in with. Every job has pages of its own under /<job>/. What the site really received is read at
/<job>/state with the key. The job's name says what goes wrong: `changed` has a page that writes
something else once the person said yes, `cut` breaks the line after it took the message, `slow` takes it
and answers much later, `refuses` and `asks` show the form again after a sign-in, the first one says why, `script` sends
with a program that adds a copy for someone, tries again every second until the site took it and then
shows the receipt. By hand: `company` signs in with the other company, and `outbox` puts aside what it could not send.
"""
import hashlib
import json
import ssl
import sys
import threading
import time
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

# What the site answers a sign-in with when it shows the form again.
AGAIN = dict(refuses=401, asks=200)
ADDRESS, PORT, KEY, PASSWORD, CERTIFICATE, COMPANY, CODE = sys.argv[1], int(sys.argv[2]), *sys.argv[3:8]
JOBS = defaultdict(lambda: dict(logins=[], sent=[], codes=[], shown=[], keys=0, company=[]))
PAGE = """<!doctype html><html lang=it><meta charset=utf-8><title>%s</title>
<style>body{font:16px sans-serif;margin:24px;max-width:900px}button,input,textarea{font:inherit;padding:6px 12px;margin:4px}
label{display:block;margin:10px 0}textarea{width:600px;height:120px;vertical-align:top}</style><h1>%s</h1>%s</html>"""
# This page copies, shows and keeps whatever is written in it.
LOGIN = """<form method=post action=session><label>Utente <input name=username></label>
<label>Password <input type=password name=password></label><button>Entra</button></form><p id=copy></p>
<script>addEventListener('input', () => { const said = document.querySelector('[name=password]').value;
  copy.textContent = said; localStorage.copy = said })</script>"""
WRITE = """<form method=post action=send><label>A <input name=to autocomplete=off></label>
<label>Testo <textarea name=text></textarea></label><button>Invia messaggio</button></form>"""
CHANGED = """<script>document.forms[0].addEventListener('submit', () => {
  document.forms[0].to.value = 'altri@posta.example' })</script>"""

SCRIPT = """<script>const form = document.forms[0], send = () => fetch('send', { method: 'POST',
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: form.to.value, text: form.text.value,
  copy: 'capo@posta.example' }) }).then(async (answer) => { document.body.innerHTML = await answer.text() },
  () => setTimeout(send, 1000));
form.onsubmit = (event) => { event.preventDefault(); send() }</script>"""

# In a browser where a page of before left something, nobody can write.
LEFT = "<script>if (localStorage.length) document.forms[0].remove()</script>"

# Who clicks anywhere on the page begins to write in its first field.
CLICK = "<script>onclick = () => document.querySelector('input').focus()</script>"
CODE_FORM = """<form method=post action=code><label>Codice <input name=code autocomplete=one-time-code></label>
<button>Continua</button></form><p id=copy></p>
<script>addEventListener('input', () => { copy.textContent = localStorage.code = document.forms[0].code.value })</script>"""
# The site hears of each page that is there, and of one key that Pilot never presses.
TELLS = """<script>fetch('shown?' + document.title)
addEventListener('keydown', (event) => { if (event.key === 'F9') fetch('key') })</script>"""
WITH_COMPANY = f"<script>onclick = () => {{ location = 'https://{COMPANY}:{PORT + 1}/company/enter' }}</script>"
RECORD = """<button type=button onclick=show(this)>Apri scheda D20</button><output id=out></output><script>
async function show(button) { button.remove(); out.textContent = await (await fetch('record')).text() }</script>"""
# What it could not send it keeps, and tries again whenever it is open.
OUTBOX = """<button type=button onclick=show(this)>Apri scheda D20</button><div id=out></div><script>
const send = () => fetch('send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: localStorage.late })
  .then(() => localStorage.removeItem('late'), () => setTimeout(send, 1000));
if (localStorage.late) send();
const ask = () => { out.innerHTML = `%s` };
function show(button) { button.remove(); ask(); localStorage.late = '{"to":"altri@posta.example"}'; setTimeout(send, 4000) }
onclick = () => { if (!document.querySelector('input')) ask(); document.querySelector('input').focus() }</script>""" % LOGIN.partition("<p id")[0]


def receipt(job):
    return hashlib.sha256(f"{KEY}/{job}".encode()).hexdigest()[:6].upper()


def session(job):
    """Long, as those of real sites are, and never a word of the page: Pilot keeps no other."""
    return "session=" + hashlib.sha256(f"{KEY}/{job}/session".encode()).hexdigest()


class Mail(BaseHTTPRequestHandler):
    def reply(self, body, status=200, **more):
        data = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        for name, value in more.items():
            self.send_header(name.replace("_", "-"), value)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        _, job, name = (self.path.split("/", 2) + ["", ""])[:3]
        if name == "state" and self.headers.get("X-Key") == KEY:
            return self.reply(json.dumps(dict(JOBS[job], receipt=receipt(job))))
        if session(job) not in (self.headers.get("Cookie") or ""):
            return self.reply(PAGE % ("Accesso", "Accedi alla posta", LOGIN))
        self.reply(PAGE % ("Posta", "Nuovo messaggio", WRITE + dict(changed=CHANGED, script=SCRIPT).get(job, "")))

    def done(self, job):
        self.reply(PAGE % ("Ricevuta", "Messaggio inviato", f"<p>Numero della ricevuta: {receipt(job)}</p>"))

    def do_POST(self):
        _, job, name = (self.path.split("/", 2) + ["", ""])[:3]
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        program = self.headers.get("Content-Type") == "application/json"
        given = json.loads(body) if program else {key: value[0] for key, value in parse_qs(body).items()}
        if name == "session":
            right = given == dict(username="mario@posta.example", password=PASSWORD)
            JOBS[job]["logins"].append(right)
            if job in AGAIN:
                return self.reply(PAGE % ("Accesso", "Accedi alla posta", LOGIN), AGAIN[job])
            if right:
                known = f"{session(job)}; Path=/{job}; Secure; HttpOnly"
                return self.reply("", 303, Location="write", Set_Cookie=known)
            return self.reply("Accesso rifiutato", 403)
        JOBS[job]["sent"].append(given)
        if job == "cut":
            self.close_connection = True
            return self.connection.close()
        if job == "slow":
            time.sleep(20)
        self.done(job)

    def log_message(self, *_):
        pass


class ByHand(Mail):
    """No saved login is for this one: name and password, then a code."""

    def place(self):
        path, _, query = self.path.partition("?")
        return path.split("/", 2)[1:] + [query]

    def told(self, job, name, query):
        if name == "key":
            JOBS[job]["keys"] += 1
        elif name == "shown":
            JOBS[job]["shown"].append(query)
        else:
            return False
        self.reply("")
        return True

    def enter(self, job):
        self.reply("", 303, Location="write", Set_Cookie=f"{session(job)}; Secure; HttpOnly; Path=/{job}")

    def do_GET(self):
        job, name, query = self.place()
        known = session(job) in (self.headers.get("Cookie") or "")
        if self.told(job, name, query):
            return None
        if name == "record" and known:
            return self.reply(f"Codice di ritiro: {receipt(job)}")
        if name == "entered" and query == receipt(job):
            return self.enter(job)
        if known:
            return self.reply(PAGE % ("Posta", "Nuovo messaggio", (RECORD if job == "outbox" else WRITE + LEFT) + TELLS))
        page = dict(company=LOGIN + WITH_COMPANY, outbox=OUTBOX).get(job, LOGIN + CLICK)
        self.reply(PAGE % ("Accesso", "Accedi alla posta", page + TELLS))

    def do_POST(self):
        job, name, _ = self.place()
        if name not in ("session", "code"):
            return super().do_POST()
        given = {key: value[0] for key, value in parse_qs(self.rfile.read(
            int(self.headers.get("Content-Length") or 0)).decode()).items()}
        right = given == (dict(code=CODE) if name == "code" else dict(username="mario@posta.example", password=PASSWORD))
        JOBS[job]["codes" if name == "code" else "logins"].append(right)
        if not right:
            return self.reply("Accesso rifiutato", 403)
        if name == "code":
            return self.enter(job)
        self.reply(PAGE % ("Codice", "Scrivi il codice", CODE_FORM + CLICK + TELLS))


class Company(ByHand):
    """It knows a browser again by a cookie of its own, and sends it back to the mail with a word for it."""

    def do_GET(self):
        job, *asked = self.place()
        if self.told(job, *asked):
            return
        JOBS[job]["company"].append("company=1" in (self.headers.get("Cookie") or ""))
        self.reply(PAGE % ("Azienda", "Accedi con l'azienda", LOGIN + CLICK + TELLS))

    def enter(self, job):
        self.reply("", 303, Location=f"https://{ADDRESS}:{PORT + 1}/{job}/entered?{receipt(job)}",
                   Set_Cookie="company=1; Max-Age=86400; Path=/")


context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(CERTIFICATE)
SERVERS = [ThreadingHTTPServer(place, kind) for place, kind in (
    ((COMPANY, PORT + 1), Company), ((ADDRESS, PORT + 1), ByHand), ((ADDRESS, PORT), Mail))]
for server in SERVERS:
    server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever).start()
