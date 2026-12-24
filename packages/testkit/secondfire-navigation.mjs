import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { company, office, sections, site, subject } from "./secondfire-pilot.mjs";

const base = new URL("../../infra/sandboxes/computer/secondfire-freefall/", import.meta.url);
const worker = process.argv[2];
const interpreter = worker ? `${worker}/python/bin/python3.13` : "python3";
const args = worker
  ? ["-I", "-B", "-S", `${worker}/continuous.py`]
  : ["-B", fileURLToPath(new URL("continuous.py", base))];
const script = await readFile(new URL("navigation.js", base), "utf8");

test("isolated page rejects changes and dispatches only verified section scrolls", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("**/*", (route) =>
    route.request().url() === `${site}/`
      ? route.fulfill({ contentType: "text/html", body: office })
      : route.abort(),
  );
  let cdp = await page.context().newCDPSession(page);
  let world, session;
  async function reset() {
    await page.goto(site);
    const { frameTree } = await cdp.send("Page.getFrameTree");
    world = (
      await cdp.send("Page.createIsolatedWorld", {
        frameId: frameTree.frame.id,
        worldName: "navigation-test",
      })
    ).executionContextId;
    session = randomUUID();
  }
  async function call(operation, index, extra = {}) {
    const value = { site, company, navigation: { session, sections, index }, ...extra };
    const result = await cdp.send("Runtime.callFunctionOn", {
      executionContextId: world,
      functionDeclaration: script,
      arguments: [{ value: operation }, { value }],
      returnByValue: true,
    });
    assert.equal(result.exceptionDetails, undefined);
    return result.result.value;
  }
  await reset();
  for (const path of ["/other", "/?other", "/#other"]) {
    await page.evaluate((path) => history.replaceState(null, "", path), path);
    assert.equal(await call("start"), null);
  }
  await page.evaluate(() => history.replaceState(null, "", "/review"));
  assert.ok(await call("start", undefined, { navigation: { session, sections, path: "/review" } }));
  for (const mutate of [
    () => document.querySelector("a").setAttribute("href", "/send"),
    () => document.querySelector("a").setAttribute("download", "export"),
    () => document.querySelector("a").setAttribute("onclick", "window.clicks++"),
    () => document.querySelector("a").setAttribute("role", "button"),
    () => document.body.append(document.createElement("input")),
    () => (document.querySelector("main").dataset.secondfireCompany = "Other"),
    () => document.querySelector("h2").replaceWith(document.querySelector("h2").cloneNode(true)),
    () => window.dispatchEvent(new Event("pointerdown")),
    () => history.pushState(null, "", "/new"),
    () => {
      history.pushState(null, "", "/new");
      history.replaceState(null, "", "/");
    },
    () => window.scrollTo(0, 200),
  ]) {
    await reset();
    assert.ok(await call("start"));
    const { pending } = await call("prepare", 0);
    await page.evaluate(mutate);
    assert.equal(
      await call("press", 0, { token: pending.token, expiresAt: Date.now() + 10000 }),
      null,
    );
    assert.equal(await page.evaluate(() => window.clicks), 0);
  }
  await reset();
  assert.ok(await call("start"));
  const { pending } = await call("prepare", 0);
  assert.equal(await call("press", 0, { token: pending.token, expiresAt: 1 }), null);
  let commands = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { messages } = JSON.parse(body);
    const content = messages.at(-1).content;
    assert.ok(content.some((part) => part.type === "image_url"));
    const chunks = messages[0].content.startsWith("Evaluate each question")
      ? [
          JSON.stringify({
            answers: JSON.parse(content.at(-1).text).questions.map((q) => ({
              name: q.name,
              probability: 0,
              score: 0,
            })),
          }),
        ]
      : commands.map((n) => `press #${n}\n`);
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const chunk of chunks)
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`);
    res.end("data: [DONE]\n\n");
  });
  server.listen(0, "localhost");
  await once(server, "listening");
  t.after(() => server.close());
  function visibleSections() {
    return page.locator("section h2").evaluateAll((headings) =>
      headings
        .filter((heading) => {
          const { top, bottom } = heading.getBoundingClientRect();
          return top >= 0 && bottom <= innerHeight;
        })
        .map((heading) => heading.textContent),
    );
  }
  async function trial(mode, interrupt) {
    await reset();
    const boot = performance.now();
    const marks = [];
    let first = true;
    for (const order of mode === "step" ? [[1], [2], [3]] : [[1, 2, 3]]) {
      commands = order;
      const child = spawn(interpreter, args, {
        timeout: 15000,
        env: { PATH: process.env.PATH },
      });
      const send = (data) => child.stdin.write(`${JSON.stringify(data)}\n`);
      const closed = once(child, "close");
      const lines = createInterface({ input: child.stdout });
      send({
        endpoint: `http://localhost:${server.address().port}/v1`,
        model: "fixture",
        token: "fixture-token",
        labels: sections.map((row) => row.label),
        order,
        task: "Visit the requested sections",
      });
      try {
        for await (const line of lines) {
          const { status, index } = JSON.parse(line);
          if (status === "finished") break;
          if (status === "capture") {
            const view = await call(first ? "start" : "inspect");
            first = false;
            const frames = [];
            for (const box of view.boxes) {
              const { data } = await cdp.send("Page.captureScreenshot", {
                format: "jpeg",
                clip: { ...box, x: box.x + view.scrollX, y: box.y + view.scrollY, scale: 1 },
              });
              frames.push(data);
            }
            assert.deepEqual(await call("inspect"), view);
            send({ frames });
          } else {
            assert.equal(status, "press");
            assert.equal(index, marks.length);
            const view = await call("prepare", index);
            assert.deepEqual(await call("inspect", index), view);
            const approval = { token: view.pending.token, expiresAt: Date.now() + 10000 };
            if (interrupt && index === 1) {
              // The pending token outlives the planner. Its remaining queue must not.
              child.kill("SIGKILL");
              assert.equal((await closed)[1], "SIGKILL");
              if (interrupt === "kill") {
                assert.equal(marks.length, 1);
                assert.deepEqual(await visibleSections(), ["Vendite"]);
                return;
              }
              await cdp.detach();
              cdp = await page.context().newCDPSession(page);
              world = undefined;
              cdp.on("Runtime.executionContextCreated", ({ context }) => {
                if (context.name === "navigation-test" && context.auxData?.type === "isolated")
                  world = context.id;
              });
              await cdp.send("Runtime.enable");
              assert.ok(world);
              assert.deepEqual(await call("inspect", index), view);
              assert.equal(await call("press", index, approval), true);
              assert.equal(await call("press", index, approval), null);
              assert.equal(await call("press", index + 1, approval), null);
              assert.equal(await page.evaluate(() => window.clicks), 0);
              return;
            }
            assert.equal(await call("press", index, approval), true);
            marks.push(performance.now() - boot);
            assert.equal(await call("press", index, approval), null);
            assert.equal(await page.evaluate(() => window.clicks), 0);
            send({ verified: true });
          }
        }
        assert.equal((await closed)[0], 0);
      } finally {
        child.kill();
      }
    }
    assert.equal(interrupt, undefined);
    assert.deepEqual(await visibleSections(), ["Posta"]);
    assert.equal(await page.locator("#Posta h3").textContent(), subject);
    assert.equal(marks.length, 3);
    const actionMs = marks.map((mark, i) => Math.round(mark - (marks[i - 1] ?? 0)));
    t.diagnostic(
      JSON.stringify({ mode, firstMs: actionMs[0], actionMs, totalMs: Math.round(marks.at(-1)) }),
    );
  }
  await trial("continuous", "kill");
  await trial("continuous", "pause");
  for (const mode of ["step", "continuous", "continuous", "step", "step", "continuous"])
    await trial(mode);
});
