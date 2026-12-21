import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer as createProxy } from "node:http";
import { createServer } from "node:https";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const fixture = `<!doctype html><title>Login</title>
<form method="post" action="/session">
<label>User <input name="username" required></label>
<label>Password <input name="password" type="password" required></label>
<button type="submit">Accedi</button>
</form>`;
const values = { username: "test@example.test", password: "example only +&=%!è" };

test("only the approved native login posts, with no fields left for a later snapshot", async (t) => {
  const profile = await mkdtemp(join(tmpdir(), "freefall-login-"));
  let browser;
  t.after(async () => {
    await browser?.close();
    await rm(profile, { recursive: true, force: true });
  });
  // An ephemeral certificate and loopback proxy exercise real Chromium redirects.
  // Playwright routing cannot intercept the follow-up GET for a fulfilled redirect.
  const keyPath = join(profile, "fixture.key");
  const cert = execFileSync(
    "openssl",
    [
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-x509",
      "-days",
      "1",
      "-subj",
      "/CN=login.example.test",
      "-keyout",
      keyPath,
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const pin = createHash("sha256")
    .update(new X509Certificate(cert).publicKey.export({ format: "der", type: "spki" }))
    .digest("base64");
  const unexpected = [];
  const posts = [];
  const landings = [];
  const visits = [];
  let redirect;
  let landing = "/other";
  let html = fixture;
  let previewRedirect = false;
  const server = createServer({ key: await readFile(keyPath), cert }, async (req, res) => {
    const chunks = [];
    for await (const piece of req) chunks.push(piece);
    const body = Buffer.concat(chunks).toString();
    if (req.method === "POST") {
      posts.push({ url: site + req.url, body: Object.fromEntries(new URLSearchParams(body)) });
      if (redirect)
        res.writeHead(redirect, {
          Location: landing,
          "Set-Cookie": "demo=active; Secure; HttpOnly; Path=/",
        });
      else res.writeHead(204);
      return res.end();
    }
    if (req.url === "/favicon.ico") {
      res.writeHead(204);
      return res.end();
    }
    if (req.url === "/other") {
      landings.push([req.method, body, req.headers.cookie]);
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end("Signed in");
    }
    if (req.url !== "/") unexpected.push(req.method);
    visits.push([req.headers["user-agent"], req.headers.cookie]);
    if (previewRedirect) {
      res.writeHead(302, { Location: "/other" });
      return res.end();
    }
    res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" });
    res.end(html);
  });
  const proxy = createProxy();
  const tunnels = new Set();
  proxy.on("connect", (request, socket, head) => {
    if (!["login.example.test:443", "other.example.test:443"].includes(request.url))
      return socket.destroy();
    const upstream = connect(server.address().port, "localhost", () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    tunnels.add(socket);
    socket.on("close", () => {
      upstream.destroy();
      tunnels.delete(socket);
    });
    socket.on("error", () => upstream.destroy());
    upstream.on("error", () => socket.destroy());
  });
  const site = "https://login.example.test";
  server.listen(0, "localhost");
  await once(server, "listening");
  proxy.listen(0, "localhost");
  await once(proxy, "listening");
  t.after(() => {
    for (const socket of tunnels) socket.destroy();
    proxy.close();
    server.close();
  });
  browser = await chromium.launchPersistentContext(profile, {
    args: [
      "--remote-debugging-port=0",
      `--ignore-certificate-errors-spki-list=${pin}`,
      `--proxy-server=http://localhost:${proxy.address().port}`,
    ],
  });
  const [port] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n");
  let page = browser.pages()[0];
  const helper = fileURLToPath(new URL("./secondfire-login.py", import.meta.url));
  function call(proposal, recording = false) {
    const command = {
      site,
      company: "Demo",
      label: "Login",
      ref: "login",
      permission: proposal ? "once" : "preview",
      login: { entry: `${site}/`, session: "a".repeat(64), ...(proposal && { values }) },
      proposal,
    };
    return new Promise((resolve, reject) => {
      const child = execFile(
        "python3",
        ["-B", helper, port],
        { timeout: 15000 },
        (error, stdout) => (error ? reject(error) : resolve(JSON.parse(stdout))),
      );
      child.stdin.end(JSON.stringify({ command, recording }));
    });
  }
  async function preview(opens = false) {
    const { proposal } = await call();
    assert.ok(proposal, `Missing preview, visits ${visits.length}`);
    assert.equal(proposal.opens, opens);
    assert.equal(proposal.path, "/session");
    assert.equal(proposal.button, "Accedi");
    assert.equal(JSON.stringify(proposal).includes(values.password), false);
    return { ...proposal, expiresAt: Date.now() + 600000 };
  }

  await browser.addCookies([{ name: "demo", value: "private", url: site }]);
  const ua = await page.evaluate(() => navigator.userAgent);
  previewRedirect = true;
  assert.equal((await call()).stopped, true);
  assert.deepEqual(landings, []);
  previewRedirect = false;
  const opening = await preview(true);
  assert.deepEqual(visits, [
    [ua, undefined],
    [ua, undefined],
  ]);
  assert.equal(browser.pages().length, 1);
  html = fixture.replace("/session", "/changed");
  assert.equal((await call(opening)).changed, true);
  assert.deepEqual(posts, []);
  assert.deepEqual(visits.at(-1), [ua, "demo=private"]);
  page = browser.pages().at(-1);
  await page.goto("about:blank");
  html = fixture;
  const fresh = await preview(true);
  await page.evaluate(() => document.body.append("Unrelated change"));
  assert.equal((await call(fresh)).verified, true);
  page = browser.pages().at(-1);
  assert.equal((await call(fresh)).changed, true);
  assert.deepEqual(posts, [{ url: `${site}/session`, body: values }]);

  await page.goto(site);
  const approved = await preview();
  assert.equal((await call({ ...approved, path: "/changed" })).changed, true);
  assert.equal((await call({ ...approved, expiresAt: 1 })).stopped, true);
  assert.equal((await call(approved, true)).stopped, true);
  assert.equal(posts.length, 1);
  const live = await preview();
  assert.equal((await call(live)).verified, true);
  assert.equal((await call(live)).changed, true);
  assert.equal(
    await page.locator("input").evaluateAll((fields) => fields.every((field) => !field.value)),
    true,
  );
  assert.deepEqual(posts, [
    { url: `${site}/session`, body: values },
    { url: `${site}/session`, body: values },
  ]);

  for (const [name, change] of [
    [
      "wrong field",
      () => {
        document.querySelector("[name=password]").type = "text";
      },
    ],
    [
      "replaced field",
      () => {
        const field = document.querySelector("[name=password]");
        field.replaceWith(field.cloneNode());
      },
    ],
    [
      "cross-origin action",
      () => {
        document.forms[0].action = "https://other.example.test";
      },
    ],
    [
      "submit override",
      () => {
        document.querySelector("button").formAction = "https://other.example.test";
      },
    ],
    [
      "GET",
      () => {
        document.forms[0].method = "get";
      },
    ],
    [
      "auto-submit",
      () => {
        document.querySelector("input").setAttribute("oninput", "this.form.submit()");
      },
    ],
    [
      "frame",
      () => {
        document.body.append(document.createElement("iframe"));
      },
    ],
  ]) {
    await page.goto(site);
    const card = await preview();
    await page.evaluate(change);
    assert.equal((await call(card)).changed, true, name);
    if (name !== "replaced field") assert.equal((await call()).stopped, true, name);
  }
  await page.goto(site);
  const changed = await preview();
  await page.evaluate(() => (document.forms[0].action = "/different"));
  assert.equal((await call(changed)).changed, true);
  const previous = (await call()).proposal;
  assert.equal(previous.path, "/different");
  await page.goto("https://other.example.test/");
  assert.equal((await call({ ...previous, expiresAt: Date.now() + 600000 })).changed, true);
  unexpected.length = 0;
  for (const force of [false, true]) {
    await page.goto(site);
    const card = await preview();
    await page.evaluate((force) => {
      window.addEventListener(
        "click",
        (event) => {
          const form = document.forms[0];
          form.method = "get";
          if (force) {
            event.preventDefault();
            form.submit();
          }
        },
        true,
      );
    }, force);
    assert.equal((await call(card)).stopped, true);
    assert.equal(await page.locator("meta[http-equiv=Content-Security-Policy]").count(), 0);
    assert.deepEqual(unexpected, []);
    assert.equal(posts.length, 2);
  }

  for (redirect of [302, 301, 303]) {
    page = await browser.newPage();
    await browser.clearCookies();
    await page.goto(site);
    assert.equal((await call(await preview())).verified, true);
    await page.waitForURL(`${site}/other`, { timeout: 3000 });
    assert.deepEqual(landings.pop(), ["GET", "", "demo=active"]);
  }
  for (redirect of [307, 308]) {
    page = await browser.newPage();
    await page.goto(site);
    assert.equal((await call(await preview())).stopped, true);
    assert.deepEqual(unexpected, []);
  }
  redirect = 302;
  for (landing of [
    `/other?data=${encodeURIComponent(values.password)}`,
    `/other/${encodeURIComponent(values.username)}`,
  ]) {
    page = await browser.newPage();
    await page.goto(site);
    assert.equal((await call(await preview())).stopped, true);
    assert.deepEqual(unexpected, []);
  }
  assert.deepEqual(landings, []);
  assert.deepEqual(
    posts.map((post) => post.url),
    Array(9).fill(`${site}/session`),
  );
});
