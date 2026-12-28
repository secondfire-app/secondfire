import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const known = JSON.parse(readFileSync(new URL("./findings.json", import.meta.url), "utf8"));

// Compare every occurrence, including repeated hits on one line. A file count alone
// would let a new finding replace a fixed one. Keep source snippets out of the list.
export function matchesKnownFindings(rule, offenders) {
  const expected = known[rule];
  if (!expected) return false;
  const current = offenders.flatMap(({ file, hits }) => {
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    return hits.map(({ line }) => {
      const digest = createHash("sha256")
        .update(lines[line - 1])
        .digest("hex")
        .slice(0, 16);
      return `${file}:${line} ${digest}`;
    });
  });
  if (current.length === 0) throw new Error(`Remove stale findings for ${rule} from findings.json`);
  current.sort();
  return current.length === expected.length && current.every((item, i) => item === expected[i]);
}
