// Pin both paths and the lines that contain an old name. Per-file counts alone
// let an unrelated new occurrence replace an old one without review.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gitEnvironment } from "../../git-environment.mjs";

export const baseline = "scripts/secondfire/name/exceptions.json";
function git(args, index) {
  const result = spawnSync("git", args, {
    env: index ?? gitEnvironment(),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0 && !(args[0] === "grep" && result.status === 1))
    throw new Error(result.error?.message ?? result.stderr);
  return result.stdout;
}

// These labels describe the reviewed rows. They never exempt a match from hashing.
function reason(file, line) {
  if (file.includes("/migrations/")) return "applied migration checksum";
  if (file.endsWith(".patch")) return "pnpm patch checksum";
  if (file === "scripts/secondfire/name/display.json")
    return "reviewed input paths before normalization";
  if (/scripts\/(checks|secondfire\/name)\//.test(file)) return "compatibility checks and fixtures";
  if (
    /\.(?:test(?:-support)?|spec|smoke)\.|\/(?:tests?|e2e|fixtures?|testkit|\.maestro)\/|\/test_|\.contract$/.test(
      file,
    )
  )
    return "existing client or data fixture";
  if (/copyright|©|SPDX-/i.test(line) || /(^|\/)(LICENSE|NOTICE)/.test(file))
    return "original attribution";
  if (file === "CHANGELOG.md") return "historical release notes before publication";
  if (file === "packages/auth/src/phone-pairing.ts")
    return "stored paired phone session user agent";
  if (file === "packages/core/src/runs/run-error.ts")
    return "stored error and installed translation key";
  if (file === "packages/secondfire-brand/src/web-assets.ts")
    return "previously published artwork URL";
  if (
    file === "packages/core/src/primitives/secondfire-published-copy.ts" ||
    file === "packages/auth/src/secondfire-copy.ts" ||
    /^apps\/secondfire\/(check-.*-package|mobile-brand-transformer)\./.test(file)
  )
    return "source spelling for brand substitution or detection";
  if (
    /^packages\/auth\/src\/(?:locales\/|.*email\.tsx)|^apps\/web\/scripts\/translations-/.test(
      file,
    ) &&
    /\bRakazo\b/.test(line)
  )
    return "original translation lookup key";
  if (file.startsWith(".agents/skills/pr-watch/")) return "existing automation comment marker";
  if (file === ".gitattributes") return "installed browser executable path";
  if (file === "apps/api/src/secondfire-brand.ts") return "upstream plugin registry identifier";
  if (file === "apps/web/server/pwa-plugin.ts" && /rakazo-pwa-/.test(line))
    return "Vite plugin identifier";
  if (/@rakazo\/sandbox-supervisor/.test(line)) return "installed Compose entry point";
  if (/@rakazo\/cli/.test(line)) return "published CLI";
  if (/github\.com\/|ghcr\.io\/|elie222\/|rakazo\.com|rakazo\.git/.test(line))
    return "original service or distribution link";
  if (/RAKAZO/.test(line)) return "existing configuration or constant";
  if (/rakazo_app|rakazo_queue/.test(line)) return "database grants and policies";
  if (/(?:sec|x)-rakazo-/i.test(line)) return "cross-version headers";
  if (/rakazo-page|window\.|rakazoDesktop|rakazoSetup/.test(line))
    return "published page or preload API";
  if (/rakazo:|com\.rakazo|dev\.rakazo|group\.com\.rakazo/.test(line))
    return "installed app, origin or deep link";
  if (
    /(\.po$|\/i18n\/|\/locales\/)/.test(file) ||
    (/\bRakazo\b/.test(line) && /\/(mobile|desktop|web)\//.test(file))
  )
    return "lookup key or build-time brand substitution";
  if (
    file.startsWith("infra/") ||
    file.startsWith("scripts/") ||
    /compose|Dockerfile|\.github|\.depot/.test(file)
  )
    return "installed service, image or host path";
  if (/\.md$|^docs\//.test(file)) return "history or documented command";
  if (file.startsWith("apps/mobile/") || file.startsWith("apps/desktop/"))
    return "native bridge, executable or storage";
  return "persisted identifier or shared protocol";
}

export function inventory(index) {
  const records = new Map();
  function record(path, line) {
    if (path === baseline) return;
    if (!records.has(path)) records.set(path, []);
    records.get(path).push(line.trim());
  }
  for (const path of git(["ls-files", "-z"], index).split("\0"))
    if (/rakazo/i.test(path)) record(path, path);
  const source = index ? ["--cached", "--threads=1"] : [];
  const hits = git(["grep", ...source, "-Iiz", "-F", "rakazo", "--"], index);
  for (const [, path, line] of hits.matchAll(/([^\0]+)\0([^\n]*)\n/g)) record(path, line);
  const output = {};
  for (const file of [...records.keys()].sort()) {
    const rows = records.get(file).sort();
    const reasons = [...new Set(rows.map((line) => reason(file, line)))].sort().join(", ");
    const lines = rows.join("\n");
    const count = lines.match(/rakazo/gi).length;
    output[file] = `${count} ${createHash("sha256").update(lines).digest("hex")} ${reasons}`;
  }
  return output;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(inventory(), null, 2));
