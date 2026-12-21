import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const site = "https://login.example.test";
const fixture = `<!doctype html><title>Login</title>
<form method="post" action="/session">
<label>User <input name="username" required></label>
<label>Password <input name="password" type="password" required></label>
<button type="submit">Accedi</button>
</form>`;
const values = { username: "test@example.test", password: "example only +&=%!è" };

test("only the approved native login posts, with no fields left for a later snapshot", async (t) => {
  const profile = await mkdtemp(join(tmpdir(), "freefall-login-"));
  const browser = await chromium.launchPersistentContext(profile, {
    args: ["--remote-debugging-port=0"],
  });
  t.after(async () => {
    await browser.close();
    await rm(profile, { recursive: true, force: true });
  });
  const [port] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n");
  let page = browser.pages()[0];
  const unexpected = [];
  const posts = [];
  let redirect;
  let html = fixture;
  let visits = 0;
  await browser.route("**/*", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      posts.push({
        url: request.url(),
        body: Object.fromEntries(new URLSearchParams(request.postData())),
      });
      if (redirect) return route.fulfill({ status: redirect, headers: { location: "/other" } });
      return route.fulfill({ status: 204 });
    }
    visits++;
    if (request.url() !== `${site}/`) unexpected.push(request.method());
    return route.fulfill({ contentType: "text/html", body: html });
  });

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
      child.stdin.end(JSON.stringify({ command, html: fixture, recording }));
    });
  }
  async function preview(opens = false) {
    const { proposal } = await call();
    assert.equal(proposal.opens, opens);
    assert.equal(proposal.path, "/session");
    assert.equal(proposal.button, "Accedi");
    assert.equal(JSON.stringify(proposal).includes(values.password), false);
    return { ...proposal, expiresAt: Date.now() + 600000 };
  }

  const opening = await preview(true);
  assert.equal(visits, 0);
  assert.equal(browser.pages().length, 1);
  html = fixture.replace("/session", "/changed");
  assert.equal((await call(opening)).changed, true);
  assert.deepEqual(posts, []);
  page = browser.pages().at(-1);
  await page.goto("about:blank");
  html = fixture;
  const fresh = await preview(true);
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

  for (redirect of [302, 307, 308]) {
    page = await browser.newPage();
    await page.goto(site);
    assert.equal((await call(await preview())).stopped, true);
    assert.deepEqual(unexpected, []);
  }
  assert.deepEqual(
    posts.map((post) => post.url),
    Array(5).fill(`${site}/session`),
  );
});
