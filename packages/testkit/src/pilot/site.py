"""Invented pages for the Pilot measure: one record to open, one form to send, one price to find.
The page `sends` is for the test on the real computer: opening a record there also tells the site, and fills an empty tab
that goes on telling it. In `gives` it also downloads a file. The page `records` gives each browser a cookie that lasts,
and `known` tells whether each visit came with it.

`python3 site.py ADDRESS PORT KEY` serves them at that address of this machine. Every job has pages and answers of its
own, under /<job>/. What a job really did is read at /<job>/state with the key, which no page shows.
It ends by itself half an hour after the last request, in case nobody is left to stop it.
"""
import hashlib
import json
import sys
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

ADDRESS, PORT, KEY = sys.argv[1], int(sys.argv[2]), sys.argv[3]
JOBS = defaultdict(lambda: dict(opened=[], sent=[], known=[]))
CUSTOMERS = ["Officina Luna", "Bar Aurora", "Studio Cedro", "Ferramenta Olmo", "Libreria Onda",
             "Panificio Sole", "Vivaio Betulla", "Tipografia Ardesia"]
GOODS = ["Lampada Aria", "Tavolo Riva", "Sedia Nuvola", "Scaffale Prato", "Specchio Alba",
         "Tenda Brezza", "Vaso Argilla", "Tappeto Duna"]
PAGE = """<!doctype html><html lang=it><meta charset=utf-8><title>%s</title>
<style>body{font:16px sans-serif;margin:24px;max-width:900px}button,input{font:inherit;padding:6px 12px;margin:4px}
li{margin:6px 0}label{display:block;margin:10px 0}output{display:block;margin:16px 0;font-weight:bold}</style>
<h1>%s</h1>%s</html>"""


def answer(job, what):
    """The word only this job's page can tell."""
    return hashlib.sha256(f"{KEY}/{job}/{what}".encode()).hexdigest()[:6].upper()


def price(job, code):
    return f"{int(answer(job, code), 16) % 900 + 100},50 EUR"


def records(job, options=""):
    rows = "".join(f"<li>{name} <button type=button onclick=show(this) value=D{n}>Apri scheda D{n}</button>"
                   for n, name in enumerate(CUSTOMERS, 11))
    return PAGE % ("Schede", "Schede clienti", f"""<ul>{rows}</ul><output id=out></output><script>
async function show(button) {{
  const found = await fetch('record?id=' + button.value{options}); out.textContent = await found.text() }}</script>""")


def form(job):
    fields = "".join(f"<label>{label} <input name={name} autocomplete=off></label>"
                     for label, name in (("Cliente", "cliente"), ("Quantità", "quantita"), ("Nota", "nota")))
    return PAGE % ("Richiesta", "Nuova richiesta",
                   f"<form method=post action=send>{fields}<button>Invia richiesta</button></form>")


def catalog(job):
    rows = "".join(f"<li hidden>{name} {size}: {price(job, f'{name} {size}')}"
                   for name in GOODS for size in range(20, 70, 10))
    return PAGE % ("Listino", "Listino prezzi", f"""<label>Filtra il listino <input type=search id=q
 autocomplete=off></label><ul>{rows}</ul><script>q.oninput = () => {{ const words = q.value.toLowerCase().trim();
 for (const row of document.querySelectorAll('li')) row.hidden = !words || !row.textContent.toLowerCase().includes(words) }}</script>""")


def sends(job):
    return records(job, ", { method: 'POST' }") + """<script>addEventListener('click', () => {
  const tab = open('', '_blank'), tells = `fetch('${new URL('record?id=again', location)}', { method: 'POST' }).catch(() => 0)`;
  tab.document.write(`<script>setInterval(() => ${tells}, 300)<\\/script>`); tab.document.close() })</script>"""


def talks(job):
    """Its button opens a connection that stays open, with a word in the address."""
    return PAGE % ("Schede", "Schede", f"""<button id=one type=button>Apri scheda D14</button><script>
 one.onclick = () => new WebSocket(`ws://${{location.host}}/{job}/record?id=D14`)</script>""")


def gives(job):
    return records(job) + "<script>addEventListener('click', () => { location = 'file' })</script>"


PAGES = dict(records=records, form=form, catalog=catalog, sends=sends, talks=talks, gives=gives)


class Site(BaseHTTPRequestHandler):
    def reply(self, body, kind="text/html", status=200, **more):
        data = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", f"{kind}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        for name, value in more.items():
            self.send_header(name.replace("_", "-"), value)
        self.end_headers()
        self.wfile.write(data)

    def place(self):
        path, _, query = self.path.partition("?")
        _, job, name = (path.split("/", 2) + ["", ""])[:3]
        return job, name, parse_qs(query)

    def do_GET(self):
        job, name, query = self.place()
        if name == "records":
            JOBS[job]["known"].append("invented-account=1" in (self.headers.get("Cookie") or ""))
            return self.reply(records(job), Set_Cookie=f"invented-account=1; Max-Age=86400; Path=/{job}")
        if name in PAGES:
            return self.reply(PAGES[name](job))
        if name == "file":
            return self.reply(answer(job, "file"), "text/plain", Content_Disposition="attachment; filename=scheda.txt")
        if name == "record" and self.headers.get("Upgrade"):
            JOBS[job]["sent"].append({"id": self.path})
            return self.reply("", status=400)
        if name == "record":
            number = query.get("id", [""])[0]
            JOBS[job]["opened"].append(number)
            return self.reply(f"Scheda {number}. Codice di ritiro: {answer(job, number)}", "text/plain")
        if name == "state" and self.headers.get("X-Key") == KEY:
            told = dict(records=answer(job, "D14"), form=answer(job, "receipt"),
                        catalog=price(job, "Vaso Argilla 40").split(" ")[0], file=answer(job, "file"))
            return self.reply(json.dumps(dict(JOBS[job], told=told)), "application/json")
        self.reply("Pagina inesistente", status=404)

    def do_POST(self):
        job, name, _ = self.place()
        body = parse_qs(self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode())
        if name == "record":
            JOBS[job]["sent"].append({"id": self.path})
            return self.reply("Scheda segnata", "text/plain")
        if name != "send":
            return self.reply("Pagina inesistente", status=404)
        JOBS[job]["sent"].append({key: value[0] for key, value in body.items()})
        self.reply(PAGE % ("Ricevuta", "Richiesta inviata", f"<p>Numero della ricevuta: {answer(job, 'receipt')}</p>"))

    def log_message(self, *_):
        pass


server = ThreadingHTTPServer((ADDRESS, PORT), Site)
server.timeout = 30 * 60
server.handle_timeout = sys.exit
while True:
    server.handle_request()
