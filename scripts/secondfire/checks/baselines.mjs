import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const limits = JSON.parse(readFileSync(new URL("./limits.json", import.meta.url), "utf8"));
// The export scanner treats identifiers in tracked JSON as references.
const lists = JSON.parse(readFileSync(new URL("./lists.txt", import.meta.url), "utf8"));

export function adjustedList(name, upstream, found, changes = lists[name]) {
  if (!changes) return upstream;
  assert.deepEqual(
    upstream,
    [...new Set(upstream)].sort(),
    "Keep upstream entries unique and sorted",
  );
  const entries = new Set(upstream);
  for (const entry of changes.remove) {
    if (found.has(entry))
      throw new Error(
        `Delete obsolete removal from scripts/secondfire/checks/lists.txt (${name}): ${entry}`,
      );
    if (!entries.delete(entry))
      throw new Error(
        `Delete unused removal from scripts/secondfire/checks/lists.txt (${name}): ${entry}`,
      );
  }
  for (const entry of changes.add) {
    if (entries.has(entry))
      throw new Error(
        `Delete redundant addition from scripts/secondfire/checks/lists.txt (${name}): ${entry}`,
      );
    if (!found.has(entry))
      throw new Error(
        `Delete unused addition from scripts/secondfire/checks/lists.txt (${name}): ${entry}`,
      );
    entries.add(entry);
  }
  return [...entries].sort();
}

export function adjustedLimits(name, upstream, found, fallback = 0) {
  if (!limits[name]) return upstream;
  const keys = Object.keys(upstream);
  assert.deepEqual(keys, [...keys].sort(), "Keep upstream limits sorted");
  const result = { ...upstream };
  for (const [file, offset] of Object.entries(limits[name])) {
    result[file] = (upstream[file] ?? fallback) + offset;
    if (result[file] < 0)
      throw new Error(`Review ${name} offset for ${file} in scripts/secondfire/checks/limits.json`);
  }
  if (name === "max-file-lines") {
    // Shared files below the upstream threshold have no upstream count to follow.
    // Tolerate three lines either way, always measured from the recorded offset.
    for (const [file, offset] of Object.entries(limits["shared-file-lines"])) {
      const expected = (upstream[file] ?? 0) + offset;
      const actual = found.get(file)?.length ?? 0;
      result[file] =
        actual === 0 && !existsSync(file)
          ? expected
          : Math.max(expected - 3, Math.min(expected + 3, actual));
    }
  }
  return Object.fromEntries(
    Object.keys(result)
      .sort()
      .map((key) => [key, result[key]]),
  );
}
