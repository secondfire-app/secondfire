// Stage 2 of the rename: moves the map, its check and their tests to Secondfire names, updates
// every reference and turns legacy markers into SECONDFIRE markers. Run it from any branch with a
// clean worktree, then commit the staged result. A second run changes nothing.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gitEnvironment } from "../git-environment.mjs";

/** Directories end with a slash; other entries are single files. */
export const MOVES = [
  ["docs/koala/", "docs/secondfire/"],
  ["scripts/koala/", "scripts/secondfire/"],
  ["scripts/checks/koala-map.test.mjs", "scripts/checks/secondfire-map.test.mjs"],
  [
    "scripts/checks/koala-translation-overrides.test.mjs",
    "scripts/checks/secondfire-translation-overrides.test.mjs",
  ],
  [
    "scripts/checks/koala-visible-brand.test.mjs",
    "scripts/checks/secondfire-visible-brand.test.mjs",
  ],
  ["scripts/checks/koala-rename-ratchet.mjs", "scripts/checks/secondfire-rename-ratchet.mjs"],
  [
    "scripts/checks/koala-rename-ratchet.test.mjs",
    "scripts/checks/secondfire-rename-ratchet.test.mjs",
  ],
  [
    "scripts/checks/koala-rename-ratchet.baseline.json",
    "scripts/checks/secondfire-rename-ratchet.baseline.json",
  ],
  [".github/workflows/koala-checks.yml", ".github/workflows/secondfire-checks.yml"],
];

/** A legacy marker: `KOALA:` followed by a feature identifier. The map check refuses it. */
export const LEGACY_MARKER = /\bKOALA:(?=[ \t]*[a-z0-9])/g;
export const LEGACY_HEADING = /^(\s*)### Koala files[ \t]*$/gm;

const REWRITES = [
  [/(?<![\w-])docs\/koala(?![\w-])/g, "docs/secondfire"],
  [/(?<![\w-])scripts\/koala(?![\w-])/g, "scripts/secondfire"],
  [/(?<![\w./-])\.\.\/koala\/(?=check-[\w-]+\.mjs)/g, "../secondfire/"],
  [/(?<![\w-])koala:check-map(?![\w-])/g, "secondfire:check-map"],
  [
    /(?<![\w-])koala-(map|translation-overrides|visible-brand)\.test\.mjs/g,
    "secondfire-$1.test.mjs",
  ],
  [/(?<![\w-])koala-rename-ratchet(?![\w-])/g, "secondfire-rename-ratchet"],
  [/(?<![\w-])koala-checks\.yml/g, "secondfire-checks.yml"],
  [LEGACY_HEADING, "$1### Secondfire files"],
  [LEGACY_MARKER, "SECONDFIRE:"],
];

const SELF_FILES = new Set([
  "scripts/secondfire/rename-markers.mjs",
  "scripts/checks/secondfire-rename-markers.test.mjs",
]);
const RATCHET = "scripts/checks/secondfire-rename-ratchet.mjs";
const BASELINE = "scripts/checks/secondfire-rename-ratchet.baseline.json";
// Prisma compares applied migrations by checksum, so they keep their old wording.
export const MIGRATIONS = /(?:^|\/)migrations\//;

export function gitRunner(cwd) {
  return (args, input) => {
    const result = spawnSync("git", args, {
      cwd,
      input,
      env: gitEnvironment(),
      encoding: "utf8",
      maxBuffer: 1 << 28,
    });
    if (result.status !== 0) {
      throw new Error(`git ${args[0]} failed: ${result.error ?? result.stderr.trim()}`);
    }
    return result.stdout;
  };
}

export function movedPath(file) {
  for (const [from, to] of MOVES) {
    if (from.endsWith("/") ? file.startsWith(from) : file === from) {
      return to + file.slice(from.length);
    }
  }
  return file;
}

export function rewriteText(text) {
  let next = text;
  for (const [pattern, replacement] of REWRITES) next = next.replace(pattern, replacement);
  return next;
}

function rewritable(file) {
  return !SELF_FILES.has(file) && file !== BASELINE && !MIGRATIONS.test(file);
}

export function readText(file) {
  if (!existsSync(file) || !lstatSync(file).isFile()) return null;
  const buffer = readFileSync(file);
  return buffer.subarray(0, 8192).includes(0) ? null : buffer.toString("utf8");
}

/** Carries baseline entries to the moved paths, then lowers them to the current counts. */
export async function updateBaseline(root, moves) {
  const baselinePath = path.join(root, BASELINE);
  const ratchetPath = path.join(root, RATCHET);
  if (!existsSync(baselinePath) || !existsSync(ratchetPath)) return false;
  const ratchet = await import(pathToFileURL(ratchetPath).href);
  const before = readFileSync(baselinePath, "utf8");
  const baseline = JSON.parse(before);
  for (const [from, to] of moves) {
    if (from in baseline) {
      baseline[to] = Math.min(baseline[to] ?? Number.POSITIVE_INFINITY, baseline[from]);
      delete baseline[from];
    }
  }
  const after = ratchet.formatBaseline(
    ratchet.tightenBaseline(baseline, ratchet.scanRepoKoalaUsage(root)),
  );
  if (after === before) return false;
  writeFileSync(baselinePath, after);
  return true;
}

export async function renameMarkers(cwd = process.cwd()) {
  const root = gitRunner(cwd)(["rev-parse", "--show-toplevel"]).trim();
  const git = gitRunner(root);
  if (git(["status", "--porcelain", "--untracked-files=no"]).trim()) {
    throw new Error(
      "Commit or set aside tracked changes first, so the result can be reviewed alone.",
    );
  }
  const files = git(["ls-files", "-z"]).split("\0").filter(Boolean);
  const tracked = new Set(files);
  const moves = files.map((file) => [file, movedPath(file)]).filter(([from, to]) => from !== to);
  for (const [from, to] of moves) {
    if (tracked.has(to)) throw new Error(`Both ${from} and ${to} exist. Keep one, then run again.`);
  }
  for (const [from, to] of moves) {
    mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
    git(["mv", "--", from, to]);
  }

  const touched = new Set(moves.map(([, to]) => to));
  let markers = 0;
  for (const file of files.map(movedPath)) {
    if (!rewritable(file)) continue;
    const absolute = path.join(root, file);
    const text = readText(absolute);
    if (text === null) continue;
    const next = rewriteText(text);
    if (next === text) continue;
    markers += text.match(LEGACY_MARKER)?.length ?? 0;
    writeFileSync(absolute, next);
    touched.add(file);
  }
  if (await updateBaseline(root, moves)) touched.add(BASELINE);
  if (touched.size) {
    git(["add", "--pathspec-from-file=-", "--pathspec-file-nul"], [...touched].join("\0"));
  }
  return { moved: moves.length, changed: touched.size, markers };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { moved, changed, markers } = await renameMarkers();
    console.log(
      changed
        ? `Moved ${moved} files, staged ${changed} files and renamed ${markers} markers. Review with git diff --cached, then commit.`
        : "Nothing to rename.",
    );
  } catch (error) {
    console.error(`Rename failed.\n${error.message}`);
    process.exitCode = 1;
  }
}
