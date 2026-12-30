import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { unplannedTables } from "./transfer-tables.js";

const root = new URL("../../../../../packages/", import.meta.url);

/** Every migration in the order it runs: ours come from both folders, and not all are models. */
function migrations() {
  return ["db/prisma/migrations/", "secondfire/migrations/"]
    .flatMap((folder) =>
      readdirSync(new URL(folder, root), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map(({ name }) => ({ name, url: new URL(`${folder}${name}/migration.sql`, root) })),
    )
    .sort((left, right) => (left.name < right.name ? -1 : 1))
    .map(({ url }) => readFileSync(url, "utf8"));
}

function tablesLeftBy(scripts: string[]) {
  const tables = new Set<string>();
  for (const script of scripts) {
    // One statement can drop several tables.
    const sql = script.replace(
      /^(\s*DROP TABLE (?:IF EXISTS )?)([^;]*,[^;]*);/gim,
      (_all, drop: string, names: string) =>
        names
          .split(",")
          .map((name) => `${drop}${name.trim()};`)
          .join("\n"),
    );
    for (const match of sql.matchAll(
      /^\s*(?:(CREATE|DROP) (?:UNLOGGED )?TABLE (?:IF (?:NOT )?EXISTS )?|(ALTER) TABLE (?:IF EXISTS )?(?:ONLY )?)(?:"?public"?\.)?"?(\w+)\b(?!"?\.)"?(?:\s+RENAME TO "?(\w+)"?)?/gim,
    )) {
      const [, action, alter, table, renamed] = match;
      if (action?.toUpperCase() === "CREATE") tables.add(table!);
      else if (!alter || renamed) tables.delete(table!);
      if (renamed) tables.add(renamed);
    }
    // One migration gives our older tables the product's name.
    const legacy = /^\s*legacy constant text := '(\w+)';/m.exec(sql)?.[1];
    for (const table of legacy ? [...tables] : [])
      if (table.startsWith(`${legacy}_`)) {
        tables.delete(table);
        tables.add(table.replace(legacy!, "secondfire"));
      }
  }
  return [...tables];
}

describe("tables made by a migration, in a Space transfer", () => {
  it("each have a decision, so a new one of ours cannot be left behind unnoticed", () => {
    const tables = tablesLeftBy(migrations());
    expect(tables).toContain("secondfire_organization_memory_archives");
    expect(unplannedTables(tables)).toEqual([]);
    expect(
      unplannedTables(
        tablesLeftBy([
          ...migrations(),
          "CREATE TABLE ours (id text);",
          "CREATE UNLOGGED TABLE ours_too (id text);",
        ]),
      ),
    ).toEqual(["ours", "ours_too"]);
  });
});
