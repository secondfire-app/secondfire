import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const migrations = fileURLToPath(new URL("../prisma/migrations/", import.meta.url));
const sqlOnly = (sql: string) => sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, "").trim();

it("keeps the official speech migration identifier without deleting operator grants", () => {
  const sql = readFileSync(
    `${migrations}/20261231160000_drop_speech_allowances/migration.sql`,
    "utf8",
  );
  expect(sqlOnly(sql)).toMatch(/^SELECT\s+1;$/i);
});

it("rejects a future migration that drops the operator speech allowance table", () => {
  for (const entry of readdirSync(migrations, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sql = sqlOnly(readFileSync(`${migrations}/${entry.name}/migration.sql`, "utf8"));
    expect(sql, entry.name).not.toMatch(/\bdrop\s+table\b[^;]*\bspeech_allowances\b/i);
  }
});
