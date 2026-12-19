import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const dbRoot = path.resolve(import.meta.dirname, "../..");

it("defaults unifiedInbox to false for new users without altering existing rows", () => {
  const schema = readFileSync(path.join(dbRoot, "prisma/schema.prisma"), "utf8");
  expect(schema).toMatch(/\bunifiedInbox\s+Boolean\s+@default\(false\)/);

  const migration = readFileSync(
    path.join(
      dbRoot,
      "prisma/migrations/20270223000000_unified_inbox_default_false/migration.sql",
    ),
    "utf8",
  );
  expect(migration.trim()).toBe(
    'ALTER TABLE "user" ALTER COLUMN "unifiedInbox" SET DEFAULT false;',
  );
  expect(migration).not.toMatch(/\bUPDATE\b/i);
});
