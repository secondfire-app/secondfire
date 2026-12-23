import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APPROVED_HISTORICAL_MIGRATIONS,
  checkKoalaRatchet,
  findBaselineSlack,
  isApprovedMigrationPath,
  readBaseline,
  scanKoalaUsage,
  scanRepoKoalaUsage,
  tightenBaseline,
} from "./secondfire-rename-ratchet.mjs";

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

test("catches new koala references, file swaps, and untightened baseline slack", () => {
  const baseFiles = new Map([
    [
      "packages/koala-pilot/migrations/20270130000000_koala_pilot_model_grants/migration.sql",
      "CREATE TABLE koala_pilot_models ();",
    ],
    ["packages/core/src/legal.ts", 'export const publisher = "Koala Manager";'],
    ["packages/core/src/a.ts", "export const koalaA = 1;\n"],
    ["packages/core/src/b.ts", "export const koalaB = 1;\n"],
  ]);
  const baseline = scanKoalaUsage([...baseFiles.keys()], (file) => baseFiles.get(file) ?? null);
  assert.deepEqual(baseline, {
    "packages/core/src/a.ts": 1,
    "packages/core/src/b.ts": 1,
  });

  // Swapping a koala from file b to file a keeps the repo total identical, but MUST FAIL per file.
  const swapped = new Map([
    ...baseFiles,
    ["packages/core/src/a.ts", "export const koalaA = 1;\nexport const koalaNew = 2;\n"],
    ["packages/core/src/b.ts", "export const secondfireB = 1;\n"],
  ]);
  const swappedCounts = scanKoalaUsage([...swapped.keys()], (file) => swapped.get(file) ?? null);
  assert.deepEqual(checkKoalaRatchet(baseline, swappedCounts), [
    { file: "packages/core/src/a.ts", found: 2, allowed: 1, delta: 1 },
  ]);
  assert.deepEqual(findBaselineSlack(baseline, swappedCounts), [
    { file: "packages/core/src/b.ts", found: 0, allowed: 1 },
  ]);

  // Adding a new non-exempt file path with koala fails.
  const withNewPath = new Map([...baseFiles, ["packages/core/src/koala-extra.ts", "export {};"]]);
  assert.deepEqual(
    checkKoalaRatchet(
      baseline,
      scanKoalaUsage([...withNewPath.keys()], (file) => withNewPath.get(file) ?? null),
    ),
    [{ file: "packages/core/src/koala-extra.ts", found: 1, allowed: 0, delta: 1 }],
  );

  // Adding another approved "Koala Manager" legal reference stays green.
  const withLegalName = new Map([
    ...baseFiles,
    ["packages/core/src/about.ts", 'export const copyright = "Copyright Koala Manager";'],
  ]);
  const legalCounts = scanKoalaUsage(
    [...withLegalName.keys()],
    (file) => withLegalName.get(file) ?? null,
  );
  assert.deepEqual(checkKoalaRatchet(baseline, legalCounts), []);
  assert.deepEqual(findBaselineSlack(baseline, legalCounts), []);

  // Tightening only lowers counts and drops clean files; it never raises.
  assert.deepEqual(
    tightenBaseline({ "a.ts": 1, "b.ts": 2, "gone.ts": 3 }, { "a.ts": 5, "b.ts": 1, "new.ts": 2 }),
    { "a.ts": 1, "b.ts": 1 },
  );
});

test("repository introduces no new non-exempt koala references above per-file baseline", () => {
  const baseline = readBaseline();
  const current = scanRepoKoalaUsage();
  const violations = checkKoalaRatchet(baseline, current);
  if (violations.length > 0) {
    const details = violations
      .map((v) => `  ${v.file}: ${v.found} found, ${v.allowed} allowed (+${v.delta})`)
      .join("\n");
    assert.fail(
      `New non-exempt 'koala' references were introduced. Use 'secondfire' instead.\n${details}`,
    );
  }
});

test("secondfire-rename-ratchet baseline allows no more than the code currently has", () => {
  const baseline = readBaseline();
  const current = scanRepoKoalaUsage();
  const slack = findBaselineSlack(baseline, current);
  if (slack.length > 0) {
    const details = slack
      .map((s) => `  ${s.file}: ${s.found} found, ${s.allowed} allowed`)
      .join("\n");
    assert.fail(
      `These baseline entries allow more than the code has. Run node scripts/checks/secondfire-rename-ratchet.mjs --tighten\n${details}`,
    );
  }
});
