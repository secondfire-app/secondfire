// Produce an unreferenced Git tree. Never execute a checkout's scripts, follow a
// symlink from the input, or use the caller's index when preparing either side.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gitEnvironment } from "../../git-environment.mjs";
import { baseline, inventory } from "./exceptions.mjs";
import { inspectText, normalizeText, originalPath } from "./rules.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));

function git(args, input, env = gitEnvironment(), allowed = [0]) {
  const result = spawnSync("git", args, { env, input, maxBuffer: 512 * 1024 * 1024 });
  if (!allowed.includes(result.status))
    throw new Error(`git ${args[0]}: ${result.error ?? result.stderr.toString().trim()}`);
  return result.stdout;
}

function fields(data) {
  return data.toString().split("\0").filter(Boolean);
}

function entries(tree) {
  const paths = new Set();
  return fields(git(["ls-tree", "-r", "-z", tree])).map((record) => {
    const tab = record.indexOf("\t");
    const file = record.slice(tab + 1);
    const [mode, , id] = record.slice(0, tab).split(" ");
    const target = originalPath(file);
    const key = target.toLowerCase();
    if (paths.has(key)) throw new Error(`Name collision at ${target}`);
    paths.add(key);
    return { file, mode, id, target };
  });
}

// Read the candidate blobs in one process. Parse byte counts, never delimit document text.
function* contents(items) {
  if (!items.length) return;
  const data = git(["cat-file", "--batch"], items.map((item) => `${item.id}\n`).join(""));
  let offset = 0;
  for (const item of items) {
    const end = data.indexOf(10, offset);
    const [id, type, length] = data.toString("ascii", offset, end).split(" ");
    if (id !== item.id || type !== "blob") throw new Error(`Missing blob for ${item.file}`);
    offset = end + 1;
    const blob = data.subarray(offset, offset + Number(length));
    offset += Number(length) + 1;
    if (blob.includes(0)) continue;
    const text = blob.toString();
    if (!Buffer.from(text).equals(blob)) throw new Error(`Invalid UTF-8 in ${item.file}`);
    yield [item, text];
  }
}

function format(directory) {
  // The longer scope wraps imports. Use the same trusted formatter for both trees.
  const config = join(dirname(directory), "biome.json");
  writeFileSync(
    config,
    JSON.stringify({
      files: {
        includes: [
          "**",
          "!**/apps/www/**/*.{css,json,mjs}",
          "!**/apps/exact/exact.mjs",
          "!**/data",
          "!**/design",
        ],
      },
      formatter: { indentStyle: "space", lineWidth: 100 },
      css: { parser: { tailwindDirectives: true } },
      markdown: { parser: { frontmatter: true } },
    }),
  );
  const result = spawnSync(
    join(root, "node_modules/.bin/biome"),
    [
      "check",
      "--write",
      "--linter-enabled=false",
      "--vcs-enabled=false",
      `--config-path=${config}`,
      "--no-errors-on-unmatched",
      ".",
    ],
    { cwd: directory, encoding: "utf8", maxBuffer: 1024 * 1024 * 8 },
  );
  if (result.status !== 0) throw new Error(result.error?.message ?? result.stderr);
}

// Format the affected product runbooks on both sides. Replaying a separate
// table-alignment patch would conflict whenever a release adds a row.
const runbooks = new Set([
  "docs/secondfire-freefall-updates.md",
  "docs/secondfire-gmail-screen.md",
  "docs/secondfire/CUTOVER.md",
  "docs/secondfire/PRESET.md",
  "docs/secondfire/chat-send-queue.md",
  "docs/secondfire/update-and-return.md",
]);

// Only rows from a reviewed version of the same file may be hidden. Consume
// each match once, so duplicating a reviewed line still shows the new copy.
function pendingRows(file, rows) {
  const base = readFileSync("docs/secondfire/UPSTREAM", "utf8").trim();
  if (!/^[a-f0-9]{40}$/.test(base)) throw new Error("Invalid upstream revision");
  const original = git(["cat-file", "blob", `${base}:${file}`], undefined, undefined, [0, 128]);
  const prior = inspectText(file, original.toString());
  if (prior.pending) return rows;
  const seen = new Map();
  for (const pair of prior.rows) {
    const key = JSON.stringify(pair);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return rows.filter((pair) => {
    const key = JSON.stringify(pair);
    if (!seen.get(key)) return true;
    seen.set(key, seen.get(key) - 1);
    return false;
  });
}

function prepare(tree, temp, pendingOnly = false) {
  const items = entries(tree);
  const hits = new Set(
    fields(git(["grep", "-Iilz", "-F", "rakazo", tree, "--"], undefined, undefined, [0, 1])).map(
      (path) => path.slice(tree.length + 1),
    ),
  );
  const candidates = items.filter(
    (item) => item.mode.startsWith("100") && (hits.has(item.file) || runbooks.has(item.file)),
  );
  if (!temp) {
    for (const [item, text] of contents(candidates)) {
      const { rows, digest, pending } = inspectText(item.file, text);
      if (!digest || (pendingOnly && !pending)) continue;
      const visible = pendingOnly ? pendingRows(item.file, rows) : rows;
      console.log(JSON.stringify({ file: item.file, digest, rows: visible }));
    }
    return;
  }
  const blocked = [];
  const changed = [];
  const configs = [];
  const files = join(temp, "source");
  for (const [item, text] of contents(candidates)) {
    const { text: next, pending } = inspectText(item.file, text);
    if (pending) blocked.push(item.file);
    if (blocked.length) continue;
    if (next === text && !runbooks.has(item.file)) continue;
    if (normalizeText(item.target, next) !== next)
      throw new Error(`Unstable rewrite: ${item.file}`);
    const target = join(files, item.target);
    mkdirSync(dirname(target), { recursive: true });
    if (/(?:^|\/)biome\.jsonc?$/.test(item.file)) configs.push([target, next]);
    else writeFileSync(target, next, { flag: "wx" });
    changed.push(item);
  }
  if (blocked.length)
    throw new Error(
      `Unreviewed display rewrites. Inspect with --inspect REV --pending:\n${blocked.join("\n")}`,
    );
  if (changed.length) {
    if (items.some((item) => item.file === "biome.jsonc")) format(files);
    for (const [file, text] of configs) writeFileSync(file, text, { flag: "wx" });
    const names = changed.map((item) => join(files, item.target));
    if (names.some((name) => /[\n\r]/.test(name))) throw new Error("Unsupported newline in path");
    const ids = git(["hash-object", "-w", "--no-filters", "--stdin-paths"], `${names.join("\n")}\n`)
      .toString()
      .trim()
      .split("\n");
    if (ids.length !== changed.length) throw new Error("Missing rewritten blob");
    changed.forEach((item, index) => {
      item.id = ids[index];
    });
  }
  const index = { ...gitEnvironment(), GIT_INDEX_FILE: join(temp, "index") };
  const rows = items.map(({ mode, id, target }) => `${mode} ${id}\t${target}\0`);
  git(["update-index", "-z", "--index-info"], rows.join(""), index);
  return git(["write-tree"], undefined, index).toString().trim();
}

export function normalizedTree(ref) {
  const tree = git(["rev-parse", "--verify", "--end-of-options", `${ref}^{tree}`])
    .toString()
    .trim();
  const temp = mkdtempSync(join(realpathSync(tmpdir()), "secondfire-name-"));
  try {
    return prepare(tree, temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// Rebuild the conversion from a later product base. Replay only the reviewed
// hooks and tooling, never the thousands of generated edits. Do not silently
// update the exception list when the incoming changes contain unfamiliar names.
function refresh(target, reviewed) {
  const base = git(["merge-base", "HEAD", target]).toString().trim();
  const original = normalizedTree(base);
  // A diff applied twice would try to add the same lines again. Comparing
  // both trees to the same base keeps identical incoming edits exactly once.
  const [candidate, ...conflicts] = fields(
    git(
      [
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        "-z",
        `--merge-base=${original}`,
        "HEAD",
        base === target ? original : normalizedTree(target),
      ],
      undefined,
      undefined,
      [0, 1],
    ),
  );
  if (conflicts.length) throw new Error(`Overlapping changes: ${conflicts.join(", ")}`);
  if (!reviewed) return candidate;
  const temp = mkdtempSync(join(realpathSync(tmpdir()), "secondfire-refresh-"));
  try {
    const index = { ...gitEnvironment(), GIT_INDEX_FILE: join(temp, "index") };
    git(["read-tree", candidate], undefined, index);
    const expected = readFileSync(reviewed, "utf8");
    if (expected !== `${JSON.stringify(inventory(index), null, 2)}\n`)
      throw new Error("References differ from the reviewed list. Rehearse the refresh again.");
    const id = git(["hash-object", "-w", "--stdin"], expected).toString().trim();
    git(["update-index", "--cacheinfo", "100644", id, baseline], undefined, index);
    return git(["write-tree"], undefined, index).toString().trim();
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function main() {
  const [command, ref, ...extra] = process.argv.slice(2);
  if (command === "--inspect" && ref) {
    const { values } = parseArgs({ args: extra, options: { pending: { type: "boolean" } } });
    const tree = git(["rev-parse", "--verify", "--end-of-options", `${ref}^{tree}`])
      .toString()
      .trim();
    return prepare(tree, undefined, values.pending);
  }
  if (command === "--tree" && ref && !extra.length) return console.log(normalizedTree(ref));
  if (!((command === "--apply" && !ref) || (command === "--refresh" && ref)))
    throw new Error(
      "Expected --inspect REV [--pending], --tree REV, --refresh REV [--reviewed FILE] [--branch NAME] or --apply",
    );
  const { values } = parseArgs({
    args: extra,
    options: { reviewed: { type: "string" }, branch: { type: "string" } },
  });
  if (git(["status", "--porcelain", "--untracked-files=no"]).length)
    throw new Error("Commit tracked changes before normalizing this branch.");
  const target =
    ref &&
    git(["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`])
      .toString()
      .trim();
  const tree = target ? refresh(target, values.reviewed) : normalizedTree("HEAD");
  const unchanged = tree === git(["rev-parse", "HEAD^{tree}"]).toString().trim();
  if (
    unchanged &&
    (!values.branch || git(["branch", "--show-current"]).toString().trim() === values.branch)
  )
    return console.log("Already normalized.");
  // Staging on the old branch alone cannot change a pull request's merge base.
  if (target && values.branch)
    git(["switch", "--no-track", "--no-overwrite-ignore", "-c", values.branch, target]);
  git(["read-tree", "-m", "-u", "HEAD", tree]);
  console.log(`Staged ${tree}. Review git diff --cached before committing.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
