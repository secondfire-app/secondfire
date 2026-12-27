import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isAtomicSpaceMigration } from "../../packages/db/src/database/secondfire-space-migration.ts";

function check(input) {
  const script = fileURLToPath(new URL("../secondfire/check-secrets.mjs", import.meta.url));
  return spawnSync(process.execPath, [script], { input, encoding: "utf8" });
}

test("preflight reports only fixed names, even with development flags and unrelated data", () => {
  const input = readFileSync(new URL("../../.env.example", import.meta.url), "utf8");
  const result = check(`${input}\nNODE_ENV=test\nRAKAZO_ALLOW_DEV_SECRETS=1\nEXTRA=sentinel\n`);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(
    result.stderr,
    "BETTER_AUTH_SECRET\nENCRYPTION_KEY\nSCREEN_PROXY_SECRET\nSANDBOX_SUPERVISOR_TOKEN\n",
  );
});

test("valid literal secrets need no optional service credentials and print nothing", () => {
  const input = ["BETTER_AUTH_SECRET", "ENCRYPTION_KEY", "SCREEN_PROXY_SECRET"]
    .map((key) => `${key}=${key.repeat(3)}`)
    .join("\n");
  const result = check(input);
  assert.equal(result.status, 0);
  assert.equal(result.stdout + result.stderr, "");
});

test("only the single transactional space security block qualifies for a retry", () => {
  const name = "20270318000000_space_tables_row_security";
  const sql = readFileSync(
    new URL(`../../packages/db/prisma/migrations/${name}/migration.sql`, import.meta.url),
    "utf8",
  );
  assert.ok(isAtomicSpaceMigration(name, sql));
  assert.ok(!isAtomicSpaceMigration("other", sql));
  assert.ok(!isAtomicSpaceMigration(name, `${sql}SELECT 1;`));
  assert.ok(!isAtomicSpaceMigration(name, sql.replace("BEGIN", "BEGIN COMMIT;")));
});
