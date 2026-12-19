import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APPROVED_HISTORICAL_MIGRATIONS,
  checkKoalaRatchet,
  isApprovedMigrationPath,
  readBaseline,
  scanKoalaUsage,
  scanRepoKoalaUsage,
  tightenBaseline,
} from "./koala-rename-ratchet.mjs";

test("approved historical migrations list has all 31 frozen directories", () => {
  assert.equal(APPROVED_HISTORICAL_MIGRATIONS.size, 31);
  assert.equal(
    isApprovedMigrationPath(
      "packages/koala-pilot/migrations/20270130000000_koala_pilot_model_grants/migration.sql",
    ),
    true,
  );
  assert.equal(
    isApprovedMigrationPath(
      "packages/secondfire/migrations/20270130000000_koala_pilot_model_grants/migration.sql",
    ),
    true,
  );
  assert.equal(
    isApprovedMigrationPath(
      "packages/db/prisma/migrations/20270130000001_koala_teaching_input_sequences/migration.sql",
    ),
    true,
  );
  assert.equal(
    isApprovedMigrationPath(
      "packages/koala-pilot/migrations/20270201000000_koala_new_migration/migration.sql",
    ),
    false,
  );
});

test("fails when a new non-exempt koala path, marker, or content reference is added", () => {
  const baseFiles = new Map([
    [
      "packages/koala-pilot/migrations/20270130000000_koala_pilot_model_grants/migration.sql",
      "CREATE TABLE koala_pilot_models ();",
    ],
    ["packages/core/src/legal.ts", 'export const publisher = "Koala Manager";'],
  ]);
  const baseline = scanKoalaUsage([...baseFiles.keys()], (file) => baseFiles.get(file) ?? null);
  assert.deepEqual(baseline, {
    paths: 0,
    markers: 0,
    contentFiles: 0,
    contentOccurrences: 0,
  });

  // Adding a new non-exempt file path with koala fails.
  const withNewPath = new Map([...baseFiles, ["packages/core/src/koala-extra.ts", "export {};"]]);
  const pathViolations = checkKoalaRatchet(
    baseline,
    scanKoalaUsage([...withNewPath.keys()], (file) => withNewPath.get(file) ?? null),
  );
  assert.equal(
    pathViolations.some((v) => v.family === "paths" && v.delta === 1),
    true,
  );

  // Adding a non-exempt koala symbol and KOALA: marker fails.
  const withNewContent = new Map([
    ...baseFiles,
    ["packages/core/src/feature.ts", "// KOALA: test\nexport const koalaFlag = true;\n"],
  ]);
  const contentViolations = checkKoalaRatchet(
    baseline,
    scanKoalaUsage([...withNewContent.keys()], (file) => withNewContent.get(file) ?? null),
  );
  assert.equal(
    contentViolations.some((v) => v.family === "markers" && v.delta === 1),
    true,
  );
  assert.equal(
    contentViolations.some((v) => v.family === "contentFiles" && v.delta === 1),
    true,
  );
  assert.equal(
    contentViolations.some((v) => v.family === "contentOccurrences" && v.delta === 2),
    true,
  );

  // Adding another approved "Koala Manager" legal reference stays green.
  const withLegalName = new Map([
    ...baseFiles,
    ["packages/core/src/about.ts", 'export const copyright = "Copyright Koala Manager";'],
  ]);
  assert.deepEqual(
    checkKoalaRatchet(
      baseline,
      scanKoalaUsage([...withLegalName.keys()], (file) => withLegalName.get(file) ?? null),
    ),
    [],
  );

  // Tightening only lowers counts and never raises them.
  assert.deepEqual(
    tightenBaseline(
      { paths: 10, markers: 5, contentFiles: 8, contentOccurrences: 20 },
      { paths: 7, markers: 6, contentFiles: 8, contentOccurrences: 15 },
    ),
    { paths: 7, markers: 5, contentFiles: 8, contentOccurrences: 15 },
  );
});

test("repository introduces no new non-exempt koala references above baseline", () => {
  const baseline = readBaseline();
  const current = scanRepoKoalaUsage();
  const violations = checkKoalaRatchet(baseline, current);
  if (violations.length > 0) {
    const details = violations
      .map((v) => `  ${v.family}: ${v.found} found, ${v.allowed} allowed (+${v.delta})`)
      .join("\n");
    assert.fail(
      `New non-exempt 'koala' references were introduced. Use 'secondfire' instead.\n${details}`,
    );
  }
});
