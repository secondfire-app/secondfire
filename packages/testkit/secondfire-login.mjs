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
import { chromium, expect } from "@playwright/test";
import { company, office, site, subject } from "./secondfire-pilot.mjs";
import { screenTrials } from "./secondfire-screen.mjs";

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
  let desktop;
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
      return res.end(desktop ?? office);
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
  // Playwright's pipe can be ready before Chromium publishes the port for the Python host.
  let port;
  await expect(async () => {
    const endpoint = await readFile(join(profile, "DevToolsActivePort"), "utf8");
    assert.match(endpoint, /^\d+\n/);
    [port] = endpoint.split("\n");
  }).toPass({ timeout: 5000 });
  let page = browser.pages()[0];
  const helper = fileURLToPath(new URL("./secondfire-login.py", import.meta.url));
  let arm;
  function call(proposal, recording = false) {
    const command = {
      site,
      company,
      label: "Login",
      ref: "login",
      permission: proposal ? "once" : "preview",
      login: {
        entry: `${site}/`,
        session: "a".repeat(64),
        ...(proposal && { values, screen: arm }),
      },
      proposal,
    };
    return host(command, recording);
  }
  function host(command, recording = false) {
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
    assert.equal(await page.title(), company);
    assert.equal(await page.locator("#Posta h3").textContent(), subject);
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

  desktop = `<!doctype html><title>Lobby</title>
  <canvas width="320" height="160"></canvas>
  <script>
    const canvas = document.querySelector("canvas");
    const context = canvas.getContext("2d");
    window.gestures = [];
    function show(title) {
      document.title=title;
      context.fillStyle="#333";context.fillRect(0,0,320,160);
      context.fillStyle="white";context.fillText("Start",4,150);context.fillText("Exit",290,150);
      context.fillStyle=title==="Library"?"#83c3ed":"white";context.fillRect(32,16,256,112);
      context.fillStyle="black";context.fillText(title,50,36);
    }
    show("Lobby");
    canvas.onclick = event => {
      gestures.push([event.offsetX,event.offsetY]);
      show("Library");
    };
    canvas.onkeyup = event => {
      gestures.push(event.key);
      if(event.key==="ArrowDown")show("Index");
    };
  </script>`;
  landing = "/other";
  page = await browser.newPage();
  await page.goto(site + landing);
  const titles = ["Lobby", "Library", "Index"];
  const fingerprints = await page.evaluate(async (names) => {
    const hashes = [];
    for (const name of names) {
      show(name);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
      hashes.push(Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(""));
    }
    return hashes;
  }, titles);
  const screen = {
    session: "b".repeat(64),
    titles,
    maxSeconds: 45,
    forbiddenKeys: ["home"],
    fingerprints,
    viewport: { canvasWidth: 320, canvasHeight: 160, x: 32, y: 16, width: 256, height: 112 },
  };
  arm = screen;
  const base = { site, company, label: "Index", ref: "e3", screen, permission: "preview" };
  async function begin() {
    page = await browser.newPage();
    await page.goto(site);
    assert.ok((await host(base)).stopped);
    assert.ok((await call(await preview())).verified);
    const { proposal } = await host(base);
    assert.equal(proposal?.verdict, "confirm");
    return {
      ...base,
      permission: "once",
      proposal: { ...proposal, expiresAt: Date.now() + 45000 },
    };
  }
  if (process.argv[2]) await screenTrials(t, process.argv[2], begin, host);
  const expired = await begin();
  const act = (command, gesture, revision) =>
    host({ ...command, screen: { ...screen, gesture, revision } });
  const capture = async (command) => {
    const { navigationFrames } = await host(command);
    assert.ok(navigationFrames?.[0]?.length > 0);
    return Number(navigationFrames[1]);
  };
  assert.ok((await host({ ...expired, proposal: { ...expired.proposal, expiresAt: 1 } })).stopped);
  assert.ok((await host(expired)).stopped);
  const route = await begin();
  assert.ok((await host({ ...route, screen: { ...screen, session: "c".repeat(64) } })).stopped);
  const initial = await capture(route);
  const click = { kind: "click", x: 40, y: 20 };
  const down = { kind: "press", key: "down" };
  for (const invalid of [
    { kind: "type", text: "test" },
    { kind: "press", key: "home" },
    { kind: "press", key: "Enter" },
    { kind: "press", key: "ctrl+s" },
    { kind: "press", key: "x" },
    { ...click, x: 500 },
    { ...click, x: 256 },
    { ...click, x: -1 },
    { ...click, y: 112 },
    { ...click, y: 141 },
  ])
    assert.ok((await act(route, invalid, initial)).stopped);
  assert.deepEqual(await page.evaluate(() => gestures), []);
  assert.equal((await act(route, click, initial)).completed, 0);
  assert.equal((await act(route, down, await capture(route))).completed, 1);
  assert.deepEqual(await page.evaluate(() => gestures), [[72, 36], "ArrowDown"]);
  assert.ok((await host(route)).stopped);

  const spoofed = await begin();
  const prior = await capture(spoofed);
  await page.evaluate(() => {
    canvas.onclick = () => {
      document.title = "Index";
    };
  });
  assert.equal((await act(spoofed, click, prior)).error, "freefall_pixels_changed");
  assert.ok((await host(spoofed)).stopped);

  const stale = await begin();
  const first = await capture(stale);
  assert.equal((await act(stale, click, first)).completed, 0);
  assert.ok((await act(stale, down, first)).stopped);
  assert.ok((await host(stale)).stopped);

  for (const [gesture, mutate] of [
    [click, () => context.fillRect(72, 36, 1, 1)],
    [down, () => context.fillRect(200, 80, 60, 30)],
    [click, () => context.fillRect(2, 148, 1, 1)],
    [
      click,
      () => {
        context.fillStyle = "#83c3ed";
        context.fillRect(32, 16, 256, 112);
        context.fillStyle = "black";
        context.fillText("Library", 50, 36);
      },
    ],
    [
      click,
      () => {
        canvas.onmousedown = () => context.fillRect(60, 28, 110, 50);
      },
    ],
    [
      down,
      () => {
        canvas.onkeydown = () => context.fillRect(90, 40, 110, 50);
      },
    ],
  ]) {
    const command = await begin();
    const rev = await capture(command);
    await page.evaluate(mutate);
    assert.ok((await act(command, gesture, rev)).stopped);
    assert.deepEqual(await page.evaluate(() => gestures), []);
    assert.ok((await host(command)).stopped);
  }
  const cover = await begin();
  const { navigationFrames } = await host(cover);
  const dimensions = await page.evaluate(async (jpeg) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${jpeg}`;
    await image.decode();
    return [image.width, image.height];
  }, navigationFrames[0]);
  assert.deepEqual(dimensions, [256, 112]);
  const shifted = { ...screen, viewport: { ...screen.viewport, x: 0, y: 0 } };
  assert.ok(
    (await host({ ...cover, screen: { ...shifted, gesture: click, revision: 0 } })).stopped,
  );
  assert.deepEqual(await page.evaluate(() => gestures), []);
  await page.evaluate(() => context.fillRect(60, 28, 110, 50));
  assert.equal((await host(cover)).error, "freefall_pixels_changed");
  for (const interrupt of [
    () => {
      document.title = "Outside";
      document.title = "Lobby";
    },
    () => {
      const title = document.querySelector("title");
      title.remove();
      document.head.append(title);
    },
    () => {
      document.body.style.transform = "scaleX(-1)";
    },
    () => history.pushState(null, "", "/changed"),
    () => document.body.append(document.createElement("input")),
  ]) {
    const command = await begin();
    const rev = await capture(command);
    await page.evaluate(interrupt);
    assert.ok((await act(command, click, rev)).stopped);
    assert.deepEqual(await page.evaluate(() => gestures), []);
  }
  const interrupted = await begin();
  const revision = await capture(interrupted);
  await page.mouse.move(11, 12);
  assert.ok((await act(interrupted, click, revision)).stopped);
  assert.deepEqual(await page.evaluate(() => gestures), []);
});
