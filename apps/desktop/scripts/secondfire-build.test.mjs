import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  rewriteSecondfireDesktopSource,
  rewriteSecondfireSetupPage,
  shippedDesktopLocaleTags,
} from "./secondfire-build.mjs";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function rewrite(relative, schemes = ["secondfire", "koala-team"]) {
  const source = readFileSync(path.join(desktop, relative), "utf8");
  return rewriteSecondfireDesktopSource(
    relative,
    source,
    schemes,
    "https://app.example.test",
    "example/computer",
  );
}

test("rewrites the desktop deep-link literals from the current sources", () => {
  const out = rewrite("src/main/windows/deep-link.ts");
  assert.ok(out.includes('export const DEEP_LINK_SCHEME = "secondfire"'));
  assert.ok(out.includes("const BOT_LINK = /^(?:secondfire|koala-team):\\/\\/app\\/"));
  assert.ok(out.includes("const SSO_LINK = /^(?:secondfire|koala-team):\\/\\/sso\\/?(?:"));
  assert.ok(
    out.includes("const MCP_OAUTH_LINK = /^(?:secondfire|koala-team):\\/\\/mcp-oauth\\/?(?:"),
  );
  assert.ok(out.includes("`secondfire://app/$" + "{encodeURIComponent(botId)}`"));
  assert.equal(out.includes("/^rakazo:\\/\\/"), false);
  assert.equal(out.includes("`rakazo://app/"), false);
});

test("drops the hosted cloud choice and the original example address", () => {
  const html = readFileSync(path.join(desktop, "src/setup-renderer/setup.html"), "utf8");
  const page = rewriteSecondfireSetupPage(html, "https://secondfire.app");
  assert.equal(/mode-cloud|Rakazo Cloud|rakazo\.example\.com/i.test(page), false);
  assert.match(page, /id="mode-existing"[^>]*checked/);
  assert.match(page, /placeholder="https:\/\/secondfire\.app" value="https:\/\/secondfire\.app"/);
});

test("ships only the Italian catalog when the Secondfire build is on", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "secondfire-locales-"));
  const previous = process.env.SECONDFIRE_PILOT;
  try {
    await writeFile(path.join(dir, "it.json"), "{}");
    await writeFile(path.join(dir, "de.json"), "{}");
    process.env.SECONDFIRE_PILOT = "1";
    assert.deepEqual(await shippedDesktopLocaleTags(dir, ["de", "it", "fr"]), ["it"]);
    assert.deepEqual(readdirSync(dir), ["it.json"]);
    delete process.env.SECONDFIRE_PILOT;
    await writeFile(path.join(dir, "de.json"), "{}");
    assert.deepEqual(await shippedDesktopLocaleTags(dir, ["de", "it"]), ["de", "it"]);
    assert.deepEqual(readdirSync(dir).sort(), ["de.json", "it.json"]);
  } finally {
    if (previous === undefined) delete process.env.SECONDFIRE_PILOT;
    else process.env.SECONDFIRE_PILOT = previous;
    await rm(dir, { recursive: true, force: true });
  }
});

test("leaves page-app untouched because the app link now lives in deep-link", () => {
  const relative = "src/main/page-app.ts";
  const source = readFileSync(path.join(desktop, relative), "utf8");
  assert.equal(rewrite(relative), source);
  assert.doesNotMatch(source, /`rakazo:\/\/app\//);
});
