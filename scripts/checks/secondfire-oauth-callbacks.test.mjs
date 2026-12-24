import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

// The owner approves each return address before the public front door opens it.
const APPROVED = ["/mcp/oauth/callback"];
const WAITING = [
  "/integrations/callback",
  "/computers/sign-in/callback",
  "/messaging/slack/callback",
  "/sso/callback",
];

test("the public front door opens only the approved OAuth returns", () => {
  const paths = read("infra/secondfire-app/Caddyfile")
    .match(/^\s*@app path (.+)$/m)[1]
    .split(/\s+/);
  const callbacks = new Set();
  for (const file of [
    "apps/web/src/App.tsx",
    "apps/web/src/lib/auth/sign-in-next.ts",
    "apps/web/src/lib/auth/sso-flow.ts",
    "apps/api/src/integrations/mcp-servers.ts",
    "apps/api/src/integrations/connection-flows.ts",
    "apps/api/src/messaging/messaging-webhook.ts",
    "apps/desktop/src/main/auth/oauth-callback.ts",
    "packages/contracts/src/computers/computer.ts",
    "packages/contracts/src/meetings/calendar.ts",
  ]) {
    for (const [, path] of read(file).matchAll(/["}](\/[\w/-]+\/callback)["`]/g)) {
      callbacks.add(path);
    }
  }
  const known = [...APPROVED, ...WAITING].sort();
  assert.deepEqual(
    [...callbacks].filter((path) => !path.startsWith("/api/")).sort(),
    known,
    "Ask the owner about a new OAuth return, then list it here as approved or waiting",
  );
  assert.deepEqual(
    known.filter((path) => paths.includes(path)),
    APPROVED,
    "The public Caddyfile must open every approved OAuth return and no other",
  );
});
