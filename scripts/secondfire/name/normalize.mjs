// Produce an unreferenced Git tree. Never execute a checkout's scripts, follow a
// symlink from the input, or use the caller's index when preparing either side.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gitEnvironment } from "../../git-environment.mjs";
import { normalizeText, originalPath } from "./rules.mjs";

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

function prepare(tree, temp) {
  const items = entries(tree);
  const hits = new Set(
    fields(git(["grep", "-Iilz", "-F", "rakazo", tree, "--"], undefined, undefined, [0, 1])).map(
      (path) => path.slice(tree.length + 1),
    ),
  );
  const candidates = items.filter((item) => item.mode.startsWith("100") && hits.has(item.file));
  const changed = [];
  const configs = [];
  const files = join(temp, "source");
  for (const [item, text] of contents(candidates)) {
    const next = normalizeText(item.file, text);
    if (next === text) continue;
    if (normalizeText(item.target, next) !== next)
      throw new Error(`Unstable rewrite: ${item.file}`);
    const target = join(files, item.target);
    mkdirSync(dirname(target), { recursive: true });
    if (/(?:^|\/)biome\.jsonc?$/.test(item.file)) configs.push([target, next]);
    else writeFileSync(target, next, { flag: "wx" });
    changed.push(item);
  }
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

function main() {
  const [command, ref, ...extra] = process.argv.slice(2);
  if (command === "--tree" && ref && !extra.length) return console.log(normalizedTree(ref));
  if (command !== "--apply" || ref) throw new Error("Expected --tree REV or --apply");
  if (git(["status", "--porcelain", "--untracked-files=no"]).length)
    throw new Error("Commit tracked changes before normalizing this branch.");
  const tree = normalizedTree("HEAD");
  if (tree === git(["rev-parse", "HEAD^{tree}"]).toString().trim())
    return console.log("Already normalized.");
  git(["read-tree", "-m", "-u", "HEAD", tree]);
  console.log(`Staged ${tree}. Review git diff --cached before committing.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
