import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("the public app proxy admits OAuth returns", () => {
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
  assert.ok(callbacks.has("/mcp/oauth/callback"));
  const missing = [...callbacks].filter(
    (path) => !paths.includes(path) && !(path.startsWith("/api/") && paths.includes("/api/*")),
  );
  assert.deepEqual(missing, [], "Add missing OAuth returns to @app in the public Caddyfile");
});
