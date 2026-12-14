import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { rewriteKoalaDesktopSource, rewriteKoalaSetupPage } from "./koala-build.mjs";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function rewrite(relative) {
  const source = readFileSync(path.join(desktop, relative), "utf8");
  return rewriteKoalaDesktopSource(
    relative,
    source,
    "koala",
    "https://app.example.test",
    "example/computer",
  );
}

test("rewrites the desktop deep-link literals from the current sources", () => {
  const out = rewrite("src/main/windows/deep-link.ts");
  assert.ok(out.includes('export const DEEP_LINK_SCHEME = "koala"'));
  assert.ok(out.includes("const BOT_LINK = /^koala:\\/\\/app\\/"));
  assert.ok(out.includes("const SSO_LINK = /^koala:\\/\\/sso\\/?(?:"));
  assert.ok(out.includes("const MCP_OAUTH_LINK = /^koala:\\/\\/mcp-oauth\\/?(?:"));
  assert.ok(out.includes("`koala://app/$" + "{encodeURIComponent(botId)}`"));
  assert.equal(out.includes("/^rakazo:\\/\\/"), false);
  assert.equal(out.includes("`rakazo://app/"), false);
});

test("drops the hosted cloud choice and the original example address", () => {
  const html = readFileSync(path.join(desktop, "src/setup-renderer/setup.html"), "utf8");
  const page = rewriteKoalaSetupPage(html, "https://test.koalamanager.com");
  assert.equal(/mode-cloud|Rakazo Cloud|rakazo\.example\.com/i.test(page), false);
  assert.match(page, /id="mode-existing"[^>]*checked/);
  assert.match(page, /placeholder="https:\/\/test\.koalamanager\.com"/);
});

test("leaves page-app untouched because the app link now lives in deep-link", () => {
  const relative = "src/main/page-app.ts";
  const source = readFileSync(path.join(desktop, relative), "utf8");
  assert.equal(rewrite(relative), source);
  assert.doesNotMatch(source, /`rakazo:\/\/app\//);
});
