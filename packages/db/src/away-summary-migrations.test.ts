import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name: string) =>
  readFileSync(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), "utf8");
it("creates only the small read table in the transactional migration", () => {
  expect(migration("29990103000000_koala_away_summary")).not.toMatch(
    /CREATE INDEX[^;]+ ON (runs|messages)/,
  );
});
it.each([
  ["29990103000001_koala_away_runs_idx_concurrent", "koala_away_runs_idx"],
  ["29990103000002_koala_away_messages_idx_concurrent", "koala_away_authored_messages_idx"],
  ["29990103000003_koala_away_waiting_idx_concurrent", "koala_away_waiting_runs_idx"],
])("builds %s concurrently as a sole idempotent statement", (name, index) => {
  const sql = migration(name)
    .replace(/--[^\n]*/g, "")
    .trim();
  expect(sql).toMatch(/^CREATE INDEX CONCURRENTLY IF NOT EXISTS /);
  expect(sql.split(";").filter((part) => part.trim())).toHaveLength(1);
  expect(sql).not.toMatch(/\bBEGIN\b/);
  expect(readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8")).toMatch(
    new RegExp(`${index}[^\n]+raw SQL`),
  );
});
