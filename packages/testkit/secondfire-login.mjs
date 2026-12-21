import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chromium } from "@playwright/test";

const script = await readFile(
  new URL("../../infra/sandboxes/computer/secondfire-freefall/login.js", import.meta.url),
  "utf8",
);
const site = "https://login.example.test";
const fixture = `<!doctype html><title>Login</title>
<form method="post" action="/session">
<label>User <input name="username" required></label>
<label>Password <input name="password" type="password" required></label>
<button type="submit">Accedi</button>
</form>`;
const values = { username: "test@example.test", password: "example-only-value" };

test("only the approved native login posts, with no fields left for a later snapshot", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const posts = [];
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      posts.push({
        url: request.url(),
        body: Object.fromEntries(new URLSearchParams(request.postData())),
      });
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ contentType: "text/html", body: fixture });
  });

  async function call(step, operation, extra = {}) {
    const cdp = await page.context().newCDPSession(page);
    try {
      const { frameTree } = await cdp.send("Page.getFrameTree");
      const { executionContextId } = await cdp.send("Page.createIsolatedWorld", {
        frameId: frameTree.frame.id,
        worldName: "login-test",
      });
      const target = page.locator(step === "submit" ? "button" : `input[name="${step}"]`);
      const spec = {
        site,
        step,
        session: "test-session",
        label: "Accedi",
        box: await target.boundingBox(),
        ...extra,
      };
      const result = await cdp.send("Runtime.callFunctionOn", {
        executionContextId,
        functionDeclaration: script,
        arguments: [{ value: operation }, { value: spec }],
        returnByValue: true,
      });
      assert.equal(result.exceptionDetails, undefined);
      return result.result.value;
    } finally {
      await cdp.detach();
    }
  }

  async function approve(step) {
    const preview = await call(step, "prepare");
    assert.ok(preview?.token, step);
    assert.equal((await call(step, "inspect")).token, preview.token);
    const args = {
      token: preview.token,
      expiresAt: Date.now() + 600_000,
      ...(step === "submit" && { values }),
    };
    assert.equal(await call(step, "execute", args), true);
    assert.equal(
      await page.locator("input").evaluateAll((fields) => fields.every((field) => !field.value)),
      true,
    );
    assert.equal(await call(step, "execute", args), null);
  }

  await page.goto(site);
  assert.equal(await call("password", "prepare"), null);
  await approve("username");
  await approve("password");
  assert.deepEqual(posts, []);
  const sent = page.waitForRequest((request) => request.method() === "POST");
  await approve("submit");
  await sent;
  assert.deepEqual(posts, [{ url: `${site}/session`, body: values }]);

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
    await approve("username");
    await approve("password");
    const { token } = await call("submit", "prepare");
    await page.evaluate(change);
    assert.equal(
      await call("submit", "execute", { token, values, expiresAt: Date.now() + 600_000 }),
      null,
      name,
    );
    await page.goto(site);
    await page.evaluate(change);
    if (name !== "replaced field") assert.equal(await call("username", "prepare"), null, name);
  }
  await page.goto(site);
  await approve("username");
  await approve("password");
  const { token } = await call("submit", "prepare");
  await page.evaluate(() => {
    window.addEventListener(
      "click",
      () => {
        document.forms[0].method = "get";
      },
      true,
    );
  });
  assert.equal(
    await call("submit", "execute", { token, values, expiresAt: Date.now() + 600_000 }),
    false,
  );
  assert.equal(posts.length, 1);
});
