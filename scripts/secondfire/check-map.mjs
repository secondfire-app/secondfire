import { spawnSync } from "node:child_process";
import { gitEnvironment } from "../git-environment.mjs";
import { normalizedTree } from "./name/normalize.mjs";
import { LEGACY_HEADING, LEGACY_MARKER, MIGRATIONS } from "./rename-markers.mjs";

const mapPath = "docs/secondfire/MAP.md";
const upstreamPath = "docs/secondfire/UPSTREAM";
const marker =
  /^\s*(?:\/\/|#|--|<!--|\/\*|\{\/\*)\s*SECONDFIRE:\s*([^\s*<>}]+)(?:\s*(?:\*\/\}|\*\/|-->)\s*)?$/;
const diffOptions = ["--no-renames", "--no-color", "--no-ext-diff", "--no-textconv"];
const trailingMarker = /\S[ \t]+\/\/\s*SECONDFIRE:\s*([a-z0-9]+(?:-[a-z0-9]+)*)$/;
const legacyMarker = new RegExp(LEGACY_MARKER.source);
const legacyHeading = new RegExp(LEGACY_HEADING.source, "m");
const renameHint =
  "Run node scripts/secondfire/rename-markers.mjs on a clean worktree, then commit.";
const markerDistance = 3;
const env = gitEnvironment();

function git(args, allowed = [0]) {
  const result = spawnSync("git", args, { env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (!allowed.includes(result.status)) {
    throw new Error(`git ${args[0]} failed: ${result.error ?? result.stderr.trim()}`);
  }
  return result.stdout;
}

function readMap(markdown) {
  if (legacyHeading.test(markdown)) {
    throw new Error(
      `${mapPath}: rename "### Koala files" to "### Secondfire files". ${renameHint}`,
    );
  }
  const features = new Set();
  const owned = new Set();
  const exceptions = new Map();
  let section = "";
  for (const line of markdown.split("\n")) {
    if (line.startsWith("#")) section = line.trim();
    const feature = /^## `([a-z0-9]+(?:-[a-z0-9]+)*)` /.exec(line)?.[1];
    if (feature) {
      if (features.has(feature)) throw new Error(`Repeated feature in the map: ${feature}.`);
      features.add(feature);
    }
    if (section === "### Secondfire files") {
      const path = /^- `([^`]+)`\s*$/.exec(line)?.[1];
      if (path) owned.add(path.replace(/\/$/, ""));
    }
    if (section === "## Exceptions") {
      const entry = /^\|\s+`([^`]+)`\s+\|\s+`([^`]+)`\s+\|\s+(.+?)\s+\|$/.exec(line);
      if (entry) {
        const [, path, id] = entry;
        if (exceptions.has(path)) throw new Error(`Repeated exception in the map: ${path}.`);
        exceptions.set(path, id);
      }
    }
  }
  if (features.size === 0) throw new Error("The map has no feature identifiers.");
  return { features, owned, exceptions };
}

function tree(ref) {
  return new Set(
    git(["ls-tree", "-r", "-t", "--name-only", "-z", ref]).split("\0").filter(Boolean),
  );
}

function grepHead(text) {
  const output = git(["grep", "-I", "-n", "-z", "-F", "-e", text, "HEAD", "--"], [0, 1]);
  // With -z the path may contain spaces, tabs, or newlines.
  return output.matchAll(/HEAD:([^\0]+)\0(\d+)\0([^\n]*)\n/g);
}

/** A branch made before the rename must not pass with markers the check no longer reads. */
function rejectLegacyMarkers() {
  const legacy = [];
  for (const [, path, line, content] of grepHead("KOALA:")) {
    if (!MIGRATIONS.test(path) && legacyMarker.test(content))
      legacy.push(`${path}:${line}: rename the KOALA marker to SECONDFIRE.`);
  }
  if (legacy.length) throw new Error([...legacy, renameHint].join("\n"));
}

function readMarkers(features, errors) {
  const byPath = new Map();
  for (const [, path, line, content] of grepHead("SECONDFIRE:")) {
    const text = content.trimEnd();
    const id = (marker.exec(text) ?? trailingMarker.exec(text))?.[1];
    if (!id) continue;
    if (!features.has(id)) errors.push(`${path}:${line}: unknown SECONDFIRE feature "${id}".`);
    if (!byPath.has(path)) byPath.set(path, []);
    byPath.get(path).push({ line: Number(line), id });
  }
  return byPath;
}

function countPatch(path, patch, marks, exception, totals, errors) {
  let lineNumber = 0;
  let insideHunk = false;
  let hunkMarks = [];
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
      const size = Number(hunk[2] ?? 1);
      const start = Number(hunk[1]);
      lineNumber = size === 0 ? start + 1 : start;
      hunkMarks = marks.filter((mark) => mark.line >= start && mark.line < start + size);
      if (!exception && hunkMarks.length === 0) {
        // For a deletion Git reports the line before the removed point.
        const end = size === 0 ? lineNumber : start + size - 1;
        hunkMarks = marks.filter(
          (mark) => mark.line >= start - markerDistance && mark.line <= end + markerDistance,
        );
        if (hunkMarks.length === 0) {
          errors.push(
            `${path}:${lineNumber}: upstream block changed with no SECONDFIRE marker within ${markerDistance} lines.`,
          );
        }
      }
      insideHunk = true;
      continue;
    }
    if (!insideHunk || (line[0] !== "+" && line[0] !== "-")) continue;
    const added = line[0] === "+";
    const position = lineNumber;
    if (added) lineNumber++;
    if (marker.test(line.slice(1).trimEnd())) continue;
    const id =
      exception ?? hunkMarks.findLast((mark) => mark.line <= position)?.id ?? hunkMarks[0]?.id;
    const counts = totals.get(id);
    if (counts) counts[added ? "added" : "removed"]++;
  }
}

function main() {
  const upstream = git(["show", `HEAD:${upstreamPath}`]).trim();
  if (!/^[0-9a-f]{40}$/.test(upstream)) {
    throw new Error(`${upstreamPath} must contain only the upstream commit.`);
  }
  if (!git(["rev-parse", "--verify", "--quiet", `${upstream}^{commit}`], [0, 1])) {
    // A squash can leave the recorded tree outside every branch in a fresh checkout.
    const flags = ["--depth=1", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules"];
    const fetch = spawnSync(
      "git",
      ["fetch", ...flags, "https://github.com/elie222/rakazo.git", upstream],
      { env: { ...env, GIT_TERMINAL_PROMPT: "0" }, stdio: "ignore", timeout: 60_000 },
    );
    if (fetch.status !== 0)
      throw new Error(
        `Upstream commit "${upstream}" is missing. Fetch Git history before the check.`,
      );
  }
  rejectLegacyMarkers();
  const { features, owned, exceptions } = readMap(git(["show", `HEAD:${mapPath}`]));
  const baseline = normalizedTree(upstream);
  const upstreamTree = tree(baseline);
  const headTree = tree("HEAD");
  const errors = [];
  for (const path of owned) {
    if (!headTree.has(path)) errors.push(`Secondfire file or directory missing in HEAD: ${path}.`);
    if (upstreamTree.has(path))
      errors.push(`The map lists an upstream path as Secondfire-owned: ${path}.`);
  }
  for (const [path, id] of exceptions) {
    if (!features.has(id)) errors.push(`${path}: exception uses unknown feature "${id}".`);
  }

  const marks = readMarkers(features, errors);
  const diffArgs = [...diffOptions, baseline, "HEAD", "--"];
  const paths = git(["diff", "--name-only", "-z", ...diffArgs])
    .split("\0")
    .filter(Boolean);
  const originalPaths = paths.filter((path) => upstreamTree.has(path));
  for (const path of originalPaths) {
    if (!marks.has(path) && !exceptions.has(path)) {
      errors.push(`${path}: upstream file changed with no SECONDFIRE marker and no map exception.`);
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));

  const totals = new Map([...features].map((id) => [id, { added: 0, removed: 0 }]));
  const patches = git(["diff", "--unified=0", "--inter-hunk-context=0", ...diffArgs])
    .split(/^diff --git /m)
    .slice(1);
  if (patches.length !== paths.length) throw new Error("Could not read every Git diff.");
  for (const [index, path] of paths.entries()) {
    if (upstreamTree.has(path))
      countPatch(path, patches[index], marks.get(path) ?? [], exceptions.get(path), totals, errors);
  }
  if (errors.length) throw new Error(errors.join("\n"));
  let added = 0;
  let removed = 0;
  let markerCount = 0;
  let exceptionCount = 0;
  for (const path of originalPaths) {
    markerCount += marks.get(path)?.length ?? 0;
    if (exceptions.has(path)) exceptionCount++;
  }
  for (const [id, counts] of totals) {
    console.log(`  ${id}  +${counts.added} / −${counts.removed}`);
    added += counts.added;
    removed += counts.removed;
  }
  console.log(`Secondfire lines in upstream files  +${added} / −${removed}`);
  const exceptionLabel = exceptionCount === 1 ? "exception" : "exceptions";
  console.log(
    `Check passed. ${originalPaths.length} upstream files changed, ${markerCount} markers, ${exceptionCount} ${exceptionLabel}.`,
  );
}

try {
  main();
} catch (error) {
  console.error(`Secondfire map check failed.\n${error.message}`);
  process.exitCode = 1;
}
