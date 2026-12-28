// Pin both paths and the lines that contain an old name. Per-file counts alone
// let an unrelated new occurrence replace an old one without review.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gitEnvironment } from "../../git-environment.mjs";

const baseline = "scripts/secondfire/name/exceptions.json";
function git(args) {
  const result = spawnSync("git", args, {
    env: gitEnvironment(),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0 && !(args[0] === "grep" && result.status === 1))
    throw new Error(result.error?.message ?? result.stderr);
  return result.stdout;
}

export function inventory() {
  const records = new Map();
  function record(path, line) {
    if (path === baseline) return;
    if (!records.has(path)) records.set(path, []);
    records.get(path).push(line.trim());
  }
  for (const path of git(["ls-files", "-z"]).split("\0"))
    if (/rakazo/i.test(path)) record(path, path);
  const hits = git(["grep", "-Iiz", "-F", "rakazo", "--"]);
  for (const [, path, line] of hits.matchAll(/([^\0]+)\0([^\n]*)\n/g)) record(path, line);
  const output = {};
  for (const file of [...records.keys()].sort()) {
    const lines = records.get(file).sort().join("\n");
    const count = lines.match(/rakazo/gi).length;
    output[file] = `${count} ${createHash("sha256").update(lines).digest("hex")}`;
  }
  return output;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(inventory(), null, 2));
