import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const { parse } = createRequire(new URL("../../infra/updater/package.json", import.meta.url))(
  "yaml",
);
const production = new URL("../../infra/compose/docker-compose.prod.docker.yml", import.meta.url);
const service = (file) => parse(readFileSync(file, "utf8")).services["data-init"];
const base = service(production);
const init = base.extends ? service(new URL(base.extends.file, production)) : base;

// Run the production command without root. Force a mismatch but assign only our own IDs.
// Insert a synchronous removal into find, after discovery and before descent or the batch.
function scan(t, remove, missing = false) {
  const cwd = mkdtempSync(join(tmpdir(), "data-init-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const root = join(cwd, "data");
  const folder = join(root, "Default/Extensions/Temp/CRX_INSTALL");
  const file = join(folder, "temporary");
  if (!missing) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, "");
  }
  const uid = process.getuid();
  const gid = process.getgid();
  const args = init.command.map((arg) =>
    arg
      .replaceAll("$$", () => "$")
      .replace("/data", "./data")
      .replace("1000:1000", `${uid}:${gid}`)
      .replace("1000, 1000", `${uid}, ${gid}`),
  );
  args[args.indexOf("-user") + 1] = String(uid + 1);
  if (remove === "directory") {
    args.splice(args.indexOf("!"), 0, "-name", "CRX_INSTALL", "-exec", "rm", "-r", "{}", ";", "-o");
  } else if (remove) {
    const action =
      remove === "file"
        ? ["rm"]
        : ["sh", "-ec", 'dir=$(dirname "$1"); rm -r "$dir"; touch "$dir"', "sh"];
    const onlyFile = ["(", "!", "-name", "temporary", "-o", "-exec"];
    args.splice(args.indexOf("-exec"), 0, ...onlyFile, ...action, "{}", ";", ")");
  }
  const result = spawnSync(args[0], args.slice(1), { cwd, encoding: "utf8" });
  assert.ifError(result.error);
  if (remove) assert.equal(existsSync(file), false);
  return result;
}

test("a Chromium directory disappears before descent, but a missing root still stops startup", (t) => {
  const result = scan(t, "directory");
  assert.equal(result.status, 0, result.stderr);
  assert.notEqual(scan(t, null, true).status, 0);
});

test("a file disappears after selection but before ownership changes", (t) => {
  const result = scan(t, "file");
  assert.equal(result.status, 0, result.stderr);
  // A non-directory in the path is ENOTDIR, not ENOENT. Fail even for a child.
  assert.notEqual(scan(t, "replace").status, 0);
});
