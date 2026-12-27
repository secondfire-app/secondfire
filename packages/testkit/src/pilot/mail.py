"""Invented mail with a sign-in, for the test on the real computer: a login, a draft, one send.

`python3 mail.py ADDRESS PORT KEY PASSWORD CERTIFICATE` serves it at that address of this machine, with
its own certificate. Every job has pages of its own under /<job>/. What the site really received is read at
/<job>/state with the key. The job's name says what goes wrong: `changed` has a page that writes
something else once the person said yes, `cut` breaks the line after it took the message, `slow` takes it
and answers much later, `script` sends
with a program that adds a copy for someone, tries again every second until the site took it and then
shows the receipt.
"""
import hashlib
import json
import ssl
import sys
import time
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

ADDRESS, PORT, KEY, PASSWORD, CERTIFICATE = sys.argv[1], int(sys.argv[2]), *sys.argv[3:6]
JOBS = defaultdict(lambda: dict(logins=[], sent=[]))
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


server = ThreadingHTTPServer((ADDRESS, PORT), Mail)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(CERTIFICATE)
server.socket = context.wrap_socket(server.socket, server_side=True)
server.serve_forever()
