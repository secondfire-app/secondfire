import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const known = JSON.parse(readFileSync(new URL("./findings.json", import.meta.url), "utf8"));
const shims = JSON.parse(readFileSync(new URL("./compatibility.json", import.meta.url), "utf8"));

// Compare every occurrence, including repeated hits on one line. A file count alone
// would let a new finding replace a fixed one. Keep source snippets out of the list.
function compare(rule, offenders, expected, baseline) {
  const remaining = [...expected];
  const errors = [];
  for (const { file, hits } of offenders) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    for (const { line } of hits) {
      const digest = createHash("sha256")
        .update(lines[line - 1])
        .digest("hex")
        .slice(0, 16);
      const index = remaining.indexOf(`${file} ${digest}`);
      if (index < 0) errors.push(`${file}:${line} — ${rule.message}`);
      else remaining.splice(index, 1);
    }
  }
  for (const entry of remaining) {
    errors.push(`Remove one unused entry from scripts/secondfire/checks/${baseline} — ${entry}`);
  }
  if (errors.length) throw new Error([`${rule.name}:`, ...errors].join("\n"));
}

export function checkFindings(rule, offenders, expected = known[rule.name]) {
  if (!expected) return false;
  compare(rule, offenders, expected, "findings.json");
  return true;
}

export function checkCompatibility(problems, expected = shims) {
  const offenders = problems.map((problem) => {
    // Only overdue shims can be recorded. Unknown releases must always fail.
    const match = /^(.+):(\d+) keeps upgrades from /.exec(problem);
    if (!match) throw new Error(problem);
    return { file: match[1], hits: [{ line: Number(match[2]) }] };
  });
  compare(
    { name: "compatibility", message: "Remove the expired shim and its obsolete fallback." },
    offenders,
    expected,
    "compatibility.json",
  );
}
