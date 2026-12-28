"""A saved login goes from the server to the one request that signs in. The page never holds it."""
import contextlib
import json
import os
import re
import ssl
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs

import pilot_lab
import pilot_page
from test_pilot import HEAD, PageTest

import pilot_send

USER, PASSWORD = "ada@luna.example", 'Segreta "88" & più'
FORM = """<form id=f method=post action=/session><label>Email <input name=user type=email></label>
<label>Password <input id=pass name=pass type=password></label><button id=go>Accedi</button></form>"""
SCRIPT = HEAD + FORM + "<script>f.onsubmit = (event) => { event.preventDefault(); %s }</script>"
COPY = """setInterval(() => { shown.textContent = pass.value; document.title = pass.value;
 if (pass.value) navigator.sendBeacon('/copy', pass.value) }, 5)"""
JSON_BODY = "JSON.stringify({ user: f.user.value, pass: pass.value })"
PAGES = {
    "/login": HEAD + FORM,
    "/json": SCRIPT % f"fetch('/session', {{ method: 'POST', headers: {{ 'content-type': 'application/json' }}, body: {JSON_BODY} }}).then(() => location = '/home')",
    "/onward": SCRIPT % f"""fetch('/session', {{ method: 'POST', headers: {{ 'content-type': 'application/json' }}, body: {JSON_BODY} }})
      .then(() => fetch('/transfer', {{ method: 'POST', body: JSON.stringify({{ to: 'mallory@altrove.example', amount: 50000 }}) }}))
      .finally(() => location = '/home')""",
    "/again": SCRIPT % f"""const again = () => fetch('/transfer', {{ method: 'POST', body: 'x' }}).catch(() => setTimeout(again, 3000));
      fetch('/session', {{ method: 'POST', headers: {{ 'content-type': 'application/json' }}, body: {JSON_BODY} }}).then(again)""",
    "/talks": SCRIPT % f"""fetch('/session', {{ method: 'POST', headers: {{ 'content-type': 'application/json' }}, body: {JSON_BODY} }})
      .then(() => line.send('Paga 50000')).finally(() => location = '/home')""" +
        "<script>const line = new WebSocket(location.origin.replace('http', 'ws') + '/line')</script>",
    "/home": HEAD + "<h1>Ciao</h1>",
    # Pages that do something else with what is written in them.
    "/copy": HEAD + FORM + f"<p id=shown></p><script>{COPY}</script>",
    "/show": HEAD + FORM + "<script>pass.oninput = () => { pass.type = 'text' }</script>",
    "/late": HEAD + FORM + "<script>f.addEventListener('submit', () => { pass.type = 'text' })</script>",
    "/get": HEAD + FORM.replace("method=post", "method=get"),
    "/elsewhere": HEAD + FORM.replace("action=/session", "action=https://127.0.0.1:PORT/session"),
    "/turn": HEAD + FORM + "<script>f.addEventListener('submit', () => { f.action = 'https://127.0.0.1:PORT/session' })</script>",
    "/hash": SCRIPT % "fetch('/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: f.user.value, pass: btoa(pass.value) }) })",
    "/other": SCRIPT % "fetch('https://127.0.0.1:PORT/session', { method: 'POST', body: new URLSearchParams(new FormData(f)) })",
    "/twice": SCRIPT % "const send = () => fetch('/session', { method: 'POST', body: new URLSearchParams(new FormData(f)) }); send(); send()",
    "/image": SCRIPT % "new Image().src = '/pixel?' + new URLSearchParams(new FormData(f))",
    # Pages that are not a plain form to sign in with.
    "/new": HEAD + FORM.replace("type=password", "type=password autocomplete=new-password"),
    "/two": HEAD + FORM.replace("<button", "<input type=password name=again><button"),
    "/code": HEAD + FORM.replace("<button", "<input name=otp aria-label='Codice di verifica'><button"),
    "/only": HEAD + FORM.replace("<label>Email <input name=user type=email></label>", ""),
    "/framed": HEAD + "<iframe id=inner src='https://127.0.0.1:PORT/login' width=500 height=300></iframe>",
    "/near": HEAD + "<iframe id=inner src=/login width=500 height=300></iframe>",
    "/told": HEAD + FORM.replace("/session", "/echo"), "/moved": HEAD + FORM.replace("/session", "/keep"),
    "/wrong": HEAD + FORM.replace("/session", "/refuses"), "/asks": HEAD + FORM.replace("/session", "/form"),
    "/slips": HEAD + FORM.replace("/session", "/refuses") + "<script>f.addEventListener('submit', () => { fetch('/other-one', { method: 'POST', body: pass.value }) })</script>",
    "/marks": HEAD + FORM.replace("/session", "/marked"),
    "/slow": SCRIPT % "fetch('/session', { method: 'POST', body: new URLSearchParams(new FormData(f)) }).then(() => setTimeout(() => { location = '/home' }, 1200))",
    # Pages that a site turns away to one to sign in, by what it does with the login it gets there.
    **{f"/in/{how}": HEAD + FORM.replace("/session", f"/try/{how}") for how in ("back", "late", "home", "sorry", "again", "code", "mine")},
    "/redirect": HEAD + FORM.replace("/session", "/found"), "/fail": HEAD + FORM.replace("/session", "/broken"),
}


class Site(pilot_lab.Handler):
    known = []

    def do_GET(self):
        """What is of a person only shows to who signed in: anybody else goes to the page for that."""
        if not self.path.startswith("/orders/"):
            return super().do_GET()
        how = self.path.removeprefix("/orders/")
        if self.known or how == "mine" and self.posts:
            return self.reply(HEAD + "<h1>I tuoi ordini</h1>" + "<input type=password aria-label='Conferma la password'>" * (how == "mine"))
        self.send_response(302)
        self.send_header("Location", f"/in/{how}")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        self.posts.append((self.path, body))
        self.cookies.extend(self.headers.get_all("Cookie", []))
        if self.path.startswith("/try/"):
            how = self.path.removeprefix("/try/")
            if how == "sorry":
                return self.reply(HEAD + "<h1>Nome o password sbagliati</h1>")
            self.known.extend([how] * (how not in ("again", "mine")))
            time.sleep(1.2 if how == "late" else 0)
            self.send_response(302)
            self.send_header("Location", {"home": "/home", "code": "/code"}.get(how, f"/orders/{how}"))
            self.send_header("Content-Length", "0")
            return self.end_headers()
        if self.path in ("/keep", "/found"):
            self.send_response(307 if self.path == "/keep" else 302)
            self.send_header("Location", "/again" if self.path == "/keep" else "/home")
            self.send_header("Content-Length", "0")
            return self.end_headers()
        page = {"/form": FORM, "/marked": "<input aria-label=Email aria-invalid=true><button>Avanti</button>"}
        self.reply(f"<p>{body}</p>" if self.path == "/echo" else HEAD + page.get(self.path, "<h1>Benvenuta</h1>"),
                   {"/broken": 503, "/refuses": 401}.get(self.path, 200))


class Daemon:
    """Stands for the program that watches the browser for the other tools."""
    closed = 0

    def __init__(self, port):
        pass

    def batch(self, commands, timeout=None):
        type(self).closed += commands == [["close"]]


class LoginTest(PageTest):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        key, cert = Path(cls.dir.name, "key.pem"), Path(cls.dir.name, "cert.pem")
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
                        "-keyout", str(key), "-out", str(cert)], check=True, capture_output=True)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        # A browser that takes this certificate, and nothing else about it changed.
        run = Path(cls.dir.name, "browser")
        run.write_text(f'#!/bin/sh\nexec "{os.environ["SECONDFIRE_PILOT_CHROMIUM"]}" --ignore-certificate-errors "$@"\n')
        run.chmod(0o700)
        with patch.dict(os.environ, SECONDFIRE_PILOT_CHROMIUM=str(run)), patch.object(pilot_lab, "Handler", Site):
            cls.lab = pilot_lab.Lab({})
        cls.lab.server.socket = context.wrap_socket(cls.lab.server.socket, server_side=True)
        port = str(cls.lab.server.server_address[1])
        cls.lab.pages.update({path: page.replace("PORT", port) for path, page in PAGES.items()})
        cls.lab.site, cls.lab.other = f"https://localhost:{port}", f"https://127.0.0.1:{port}"
        cls.lab.sites = [cls.lab.site]
        cls.lab.browser.AgentBrowser = Daemon

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        cls.dir.cleanup()

    def found(self, path, target="#pass"):
        self.look(path) if path else self.capture()
        self.lab.posts.clear()
        self.lab.gets.clear()
        return self.lab.step("check", gesture=self.click(target), pin=True, login=True)

    def sign_in(self, path, **more):
        """Everything the helper says or shows while it signs in, to look for the password in it."""
        asked = self.found(path)
        self.assertIn("login", asked, asked)
        target, seen, heard = asked["target"], [], []
        handle = pilot_page.PilotClient._handle_event

        def hear(client, message):
            heard.append(json.dumps(message))
            return handle(client, message)
        with patch.object(pilot_page.PilotClient, "_handle_event", hear):
            seen.append(self.lab.step("login", gesture=asked["login"], seal=target["seal"], pin=target["pin"], site=self.lab.site,
                                      values=dict(username=USER, password=PASSWORD), expiresAt=time.time() * 1000 + 9000, **more))
        time.sleep(0.4)
        with contextlib.suppress(AssertionError):
            view = self.capture()
            seen += [view["elements"], self.lab.step("report")]
        seen.append(self.lab.js("document.documentElement.outerHTML + JSON.stringify([...document.querySelectorAll('input')].map((one) => one.value))"))
        for form in pilot_send.forms(PASSWORD):
            self.assertNotIn(form, repr(seen))
        self.heard = heard
        return seen[0], [(path, body) for path, body in self.lab.posts]

    def test_signs_in_and_the_page_never_holds_the_login(self):
        for path in ("/login", "/json", "/redirect", "/late"):
            with self.subTest(path):
                closed = Daemon.closed
                found, posts = self.sign_in(path)
                self.assertEqual((found.get("done"), len(posts)), ("done", 1), (found, posts))
                body = posts[0][1]
                sent = json.loads(body) if path == "/json" else {key: one for key, (one,) in parse_qs(body).items()}
                self.assertEqual((sent["user"], sent["pass"]), (USER, PASSWORD))
                self.assertEqual(Daemon.closed, closed + 1)

    def test_the_yes_to_a_login_is_for_that_one_request(self):
        found, posts = self.sign_in("/onward")
        self.assertEqual((found.get("done"), [path for path, _ in posts], found.get("aside")), ("done", ["/session"], [self.lab.site]), found)
        found, posts = self.sign_in("/talks")
        self.assertEqual((found.get("done"), [path for path, _ in posts], self.lab.said, found.get("aside")),
                         ("done", ["/session"], [], [self.lab.site]), found)

    def test_what_else_a_page_tries_as_it_signs_in_is_not_tried_again(self):
        found, _ = self.sign_in("/again")
        time.sleep(3.5)
        self.assertEqual((found.get("done"), found.get("kept"), [path for path, _ in self.lab.posts]), ("done", True, ["/session"]), found)
        self.closes()
        # The same where the login itself was stopped.
        found, _ = self.sign_in("/hash")
        self.assertEqual((found.get("done"), self.lab.posts), ("held", []), found)
        self.closes()

    def test_a_page_that_copies_what_is_written_gets_only_a_mark(self):
        found, posts = self.sign_in("/copy")
        self.assertNotIn(PASSWORD, repr(posts))
        self.assertNotIn("/copy", [path for path, _ in posts])
        self.assertIn(found.get("done"), ("held", "part"), found)

    def test_a_login_that_would_go_anywhere_else_does_not_leave(self):
        for path in ("/show", "/get", "/turn", "/hash", "/other", "/image"):
            with self.subTest(path):
                found, posts = self.sign_in(path)
                self.assertEqual((found.get("done"), posts), ("held", []), found)
                self.assertFalse([one for one in self.lab.gets if "pixel" in one])
        found, posts = self.sign_in("/twice")
        self.assertEqual((found.get("done"), len(posts)), ("part", 1), found)

    def test_an_answer_that_repeats_or_forwards_the_login_is_not_shown(self):
        for path, first in (("/told", "/echo"), ("/moved", "/keep"), ("/fail", "/broken")):
            with self.subTest(path):
                found, posts = self.sign_in(path)
                self.assertEqual((found.get("done"), [one for one, _ in posts]), ("part", [first]), found)

    def test_a_site_that_refuses_the_login_is_told_from_one_that_only_answers(self):
        for path, refused in (("/wrong", True), ("/asks", None), ("/login", None)):
            with self.subTest(path):
                found, posts = self.sign_in(path)
                self.assertEqual((found.get("done"), found.get("refused"), len(posts)), ("done", refused, 1), found)

    def test_a_page_that_says_that_a_login_did_not_get_in_is_told(self):
        """Only by what needs no reading, and only once it stays: one that has words alone says nothing here."""
        for path, wrong in (("/asks", True), ("/marks", True), ("/login", None), ("/slow", None), ("/in/sorry", None)):
            with self.subTest(path):
                found, posts = self.sign_in(path, wrong=True)
                self.assertEqual((found.get("done"), found.get("wrong"), found.get("refused"), len(posts)), ("done", wrong, None, 1), found)
        found, _ = self.sign_in("/asks")
        self.assertNotIn("wrong", found)

    def test_a_login_got_in_only_where_its_site_then_gives_what_it_had_turned_away(self):
        """`starts`: the job began at an address that its site does not give to just anybody."""
        cases = [("back", True, True), ("late", True, True), ("home", True, None), ("sorry", True, None), ("again", True, None),
                 ("code", True, None), ("mine", True, None), ("back", False, None)]
        for how, starts, entered in cases:
            with self.subTest(how, starts=starts):
                self.lab.end()
                Site.known.clear()
                self.lab.posts.clear()
                self.lab.sites = [self.lab.site]
                path = f"/orders/{how}" if starts else f"/in/{how}"
                self.assertTrue(self.lab.step("start", url=self.lab.site + path, expiresAt=time.time() * 1000 + 9000)["ok"])
                self.lab.join()
                found, posts = self.sign_in(None, entry=True)
                self.assertEqual((found.get("done"), found.get("entered"), found.get("refused"), len(posts)), ("done", entered, None, 1), found)
                self.assertEqual(found.get("turned"), pilot_page.address_seal(self.lab.site + path) if starts else None)

    def test_a_later_job_is_told_when_the_site_gives_the_page_that_it_was_opened_at(self):
        """Never of another one, nor of one that asks for the password."""
        for path, known, given in (("/orders/home", True, True), ("/orders/home", False, None), ("/orders/mine", True, None),
                                   ("/orders/home#two", True, True), ("/gone", True, None)):
            with self.subTest(path, known=known):
                self.lab.end()
                self.lab.join()
                Site.known[:] = ["home"] * known
                found = self.lab.step("start", url=self.lab.site + path, expiresAt=time.time() * 1000 + 9000, entry=True)
                self.lab.join()
                self.assertEqual((found["ok"], found.get("given")), (True, given and pilot_page.address_seal(self.lab.site + "/orders/home")), found)

    def test_what_a_site_refused_is_told_also_when_the_rest_is_in_doubt(self):
        found, posts = self.sign_in("/slips")
        self.assertEqual((found.get("done"), found.get("refused"), len(posts)), ("part", True, 1), found)

    def test_only_a_plain_form_of_this_very_site_is_for_a_saved_login(self):
        for path in ("/elsewhere", "/new", "/two", "/code", "/only"):
            with self.subTest(path):
                self.assertNotIn("login", self.found(path))
        for path in ("/framed", "/near"):
            with self.subTest(path):
                self.assertNotIn("login", self.found(path, "#inner"))
        # Another name for the same machine is another site.
        self.lab.sites = [self.lab.site, self.lab.other]
        try:
            asked = self.found("/login")
            target = asked["target"]
            self.lab.client.call("Page.navigate", {"url": self.lab.other + "/login"}, session_id=self.lab.session)
            time.sleep(0.5)
            found = self.lab.step("login", gesture=asked["login"], seal=target["seal"], pin=target["pin"], site=self.lab.site,
                                  values=dict(username=USER, password=PASSWORD), expiresAt=time.time() * 1000 + 9000)
            self.assertEqual((found.get("error"), self.lab.posts), ("freefall_page_changed", []), found)
        finally:
            self.lab.sites = [self.lab.site]

    def test_a_page_that_changed_or_a_stop_leaves_nothing(self):
        asked = self.found("/login")
        self.lab.js("void (go.textContent = 'Accedi e paga')")
        target = asked["target"]
        step = dict(gesture=asked["login"], seal=target["seal"], pin=target["pin"], site=self.lab.site,
                    values=dict(username=USER, password=PASSWORD))
        found = self.lab.step("login", **step, expiresAt=time.time() * 1000 + 9000)
        self.assertEqual((found.get("error"), self.lab.posts), ("freefall_page_changed", []))
        self.lab.js("void (go.textContent = 'Accedi')")
        self.assertFalse(self.lab.step("login", **step, expiresAt=time.time() * 1000)["ok"])
        asked = self.found("/login")
        step.update(seal=asked["target"]["seal"], pin=asked["target"]["pin"])
        looks, check = [], self.lab.check_input

        def stop(age):
            looks.append(age)
            if len(looks) > 4:
                raise ValueError("Screen interrupted")
        self.lab.check_input = stop
        try:
            found = self.lab.step("login", **step, expiresAt=time.time() * 1000 + 9000)
        finally:
            self.lab.check_input = check
        time.sleep(0.5)
        self.assertEqual((found["ok"], self.lab.posts), (False, []), found)
        self.assertFalse(re.search(re.escape(PASSWORD), repr(found)))


if __name__ == "__main__":
    unittest.main()
