import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

export const BASELINE_PATH = path.join(here, "secondfire-rename-ratchet.baseline.json");

/**
 * Approved historical Prisma migration directories (30 in koala-pilot + 1 in db).
 * Database history identifies migrations by folder name, so these 31 directories stay untouched
 * even after moving packages/koala-pilot -> packages/secondfire.
 */
export const APPROVED_HISTORICAL_MIGRATIONS = new Set([
  "20270130000000_koala_pilot_model_grants",
  "20270130000001_koala_teaching_input_sequences",
  "20270130010000_koala_space_permissions",
  "20270130020000_koala_data_levels",
  "20270130030000_koala_approvals_and_keys",
  "20270130040000_koala_program_key_revocation",
  "20270130050000_koala_chat_projects_teams",
  "20270130060000_koala_memory",
  "20270130070000_koala_johnny",
  "20270130080000_koala_johnny_bridge",
  "20270130090000_koala_company_models",
  "20270130100000_koala_document_level_insider",
  "20270130110000_koala_johnny_room_status",
  "20270130120000_koala_appearance",
  "20270130130000_koala_personal_models",
  "20270130140000_koala_thread_voice_candidates",
  "20270130150000_koala_workspace_collections",
  "20270130160000_koala_base_memory",
  "20270130170000_koala_erasure_receipt_space_name",
  "20270130180000_koala_bot_computer_defaults",
  "20270130190000_koala_organization_memory",
  "20270130200000_koala_memory_sync_state",
  "20270130210000_koala_arkbrain_documents",
  "20270130220000_koala_arkbrain_lifecycle",
  "20270130230000_koala_arkbrain_deferred_purge",
  "20270130240000_koala_memory_migration",
  "20270130250000_koala_chat_send_queue",
  "20270130260000_koala_arkbrain_loopback",
  "20270130270000_koala_arkbrain_rejoin_lock",
  "20270131000000_koala_arkbrain_import_receipts",
  "20270131010000_koala_arkbrain_external_consent",
]);

const MIGRATION_PATH =
  /^(?:packages\/(?:koala-pilot|secondfire)\/migrations|packages\/db\/prisma\/migrations)\/([^/]+)\//;

/** Legal publisher name approved by the owner to remain outside the rename. */
const APPROVED_PHRASES = [/\bKoala Manager\b/g];

/** These files name the old spelling in order to count it or to replace it. */
const SELF_FILES = new Set([
  "scripts/secondfire/name/exceptions.json", // Includes immutable migration paths.
  "scripts/checks/secondfire-rename-ratchet.mjs",
  "scripts/checks/secondfire-rename-ratchet.test.mjs",
  "scripts/checks/secondfire-rename-ratchet.baseline.json",
  "scripts/secondfire/rename-markers.mjs",
  "scripts/checks/secondfire-rename-markers.test.mjs",
  "scripts/secondfire/rename-code.mjs",
  "scripts/checks/secondfire-rename-code.test.mjs",
]);

const KOALA_TOKEN = /koala/gi;

export function isApprovedMigrationPath(filePath) {
  const match = MIGRATION_PATH.exec(filePath);
  return Boolean(match && APPROVED_HISTORICAL_MIGRATIONS.has(match[1]));
}

export function isExemptFile(filePath) {
  return SELF_FILES.has(filePath) || isApprovedMigrationPath(filePath);
}

export function stripApprovedPhrases(text) {
  let result = text;
  for (const pattern of APPROVED_PHRASES) {
    result = result.replace(pattern, "");
  }
  return result;
}

export function listRepoFiles(root = repoRoot) {
  return execFileSync("git", ["ls-files", "-z", "--cached"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  })
    .split("\0")
    .filter(Boolean);
}

function isLikelyBinary(buffer) {
  const sample = buffer.subarray(0, 8192);
  return sample.includes(0);
}

/**
 * Counts non-exempt `koala` hits in a single file:
 * - +1 if the repository-relative path contains `koala`
 * - +N for each `koala` occurrence in text content after stripping approved phrases
 */
export function countFileKoala(filePath, content) {
  if (isExemptFile(filePath)) return 0;
  let count = /koala/i.test(filePath) ? 1 : 0;
  if (content !== null) {
    const cleaned = stripApprovedPhrases(content);
    const matches = cleaned.match(KOALA_TOKEN);
    if (matches) count += matches.length;
  }
  return count;
}

/**
 * Scans a list of files and returns a per-file map `Record<filePath, count>` containing only
 * non-exempt files with at least 1 hit. Accepts `readContent(file)` for deterministic tests.
 */
export function scanKoalaUsage(files, readContent) {
  const counts = {};
  for (const file of files) {
    if (isExemptFile(file)) continue;
    const count = countFileKoala(file, readContent(file));
    if (count > 0) counts[file] = count;
  }
  return counts;
}

export function scanRepoKoalaUsage(root = repoRoot) {
  const files = listRepoFiles(root);
  return scanKoalaUsage(files, (file) => {
    let buffer;
    try {
      buffer = readFileSync(path.join(root, file));
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") return null;
      throw error;
    }
    if (isLikelyBinary(buffer)) return null;
    return buffer.toString("utf8");
  });
}

export function readBaseline(baselinePath = BASELINE_PATH) {
  return JSON.parse(readFileSync(baselinePath, "utf8"));
}

/** Sorted keys, one entry per line, so parallel PRs rarely touch the same lines. */
export function formatBaseline(counts) {
  const sorted = Object.fromEntries(
    Object.entries(counts)
      .filter(([, count]) => count > 0)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

/** Files whose current count exceeds the baseline; files absent from the baseline are allowed 0. */
export function checkKoalaRatchet(baseline, current) {
  const violations = [];
  for (const [file, found] of Object.entries(current)) {
    const allowed = baseline[file] ?? 0;
    if (found > allowed) {
      violations.push({ file, found, allowed, delta: found - allowed });
    }
  }
  return violations.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/** Baseline entries that allow more than the file currently has (deleted, cleaned, or reduced). */
export function findBaselineSlack(baseline, current) {
  const loose = [];
  for (const [file, allowed] of Object.entries(baseline)) {
    const found = current[file] ?? 0;
    if (allowed > found) {
      loose.push({ file, found, allowed });
    }
  }
  return loose.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/** Lowers each entry to its current count and drops files that are gone or clean. Never raises. */
export function tightenBaseline(baseline, current) {
  const next = {};
  for (const [file, allowed] of Object.entries(baseline)) {
    const found = current[file] ?? 0;
    if (found > 0) next[file] = Math.min(allowed, found);
  }
  return next;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode === "--freeze") {
    const current = scanRepoKoalaUsage();
    writeFileSync(BASELINE_PATH, formatBaseline(current));
    console.log(`Froze secondfire-rename-ratchet baseline (${Object.keys(current).length} files).`);
  } else if (mode === "--tighten") {
    const current = scanRepoKoalaUsage();
    const next = tightenBaseline(readBaseline(), current);
    writeFileSync(BASELINE_PATH, formatBaseline(next));
    console.log(
      `Tightened secondfire-rename-ratchet baseline (${Object.keys(next).length} files).`,
    );
  } else {
    const current = scanRepoKoalaUsage();
    const baseline = readBaseline();
    const violations = checkKoalaRatchet(baseline, current);
    const slack = findBaselineSlack(baseline, current);
    if (violations.length > 0) {
      console.error(
        "secondfire-rename-ratchet failed: new non-exempt 'koala' references were introduced.",
      );
      for (const v of violations) {
        console.error(`  ${v.file}: ${v.found} found, ${v.allowed} allowed (+${v.delta})`);
      }
      process.exitCode = 1;
    } else if (slack.length > 0) {
      console.error(
        "secondfire-rename-ratchet failed: baseline allows more than the code has. Run node scripts/checks/secondfire-rename-ratchet.mjs --tighten",
      );
      for (const s of slack) {
        console.error(`  ${s.file}: ${s.found} found, ${s.allowed} allowed`);
      }
      process.exitCode = 1;
    } else {
      console.log(`secondfire-rename-ratchet passed (${Object.keys(current).length} files).`);
    }
  }
}
