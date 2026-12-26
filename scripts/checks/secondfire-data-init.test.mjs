import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { findOutsideHomes } from "../secondfire/update-lib.mjs";

const { parse } = createRequire(new URL("../../infra/updater/package.json", import.meta.url))(
  "yaml",
);
const production = new URL("../../infra/compose/docker-compose.prod.docker.yml", import.meta.url);
const service = (file) => parse(readFileSync(file, "utf8")).services["data-init"];
const base = service(production);
const init = service(new URL(base.extends.file, production));

// Run the production scan unprivileged. Force ownership changes to our own IDs.
// Insert a synchronous removal immediately before the selected operation.
function scan(t, before, action, missing = false) {
  const cwd = mkdtempSync(join(tmpdir(), "data-init-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const root = join(cwd, "data");
  const folder = join(root, "Default/Extensions/Temp/CRX_INSTALL");
  const file = join(folder, "temporary");
  if (!missing) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, "");
    symlinkSync("absent", join(root, "dangling"));
  }
  const [perl, flag, source, mount] = init.command;
  assert.equal(mount, "/data");
  const code = source
    .replaceAll("$$", () => "$")
    .replace("1000, 1000", `${process.getuid()}, ${process.getgid()}`)
    .replace("$uid != 1000", "$uid != -1")
    .replace(before, () => `${action}\n${before}`);
  const result = spawnSync(perl, [flag, code, root], { cwd, encoding: "utf8" });
  assert.ifError(result.error);
  if (!missing && action.includes("unlink")) assert.equal(existsSync(file), false);
  return result;
}

test("a Chromium directory disappears before descent, but a missing root still stops startup", (t) => {
  const result = scan(
    t,
    "unless (opendir",
    `
    if ($name eq "CRX_INSTALL") {
        unlink "$name/temporary" or die $!;
        rmdir $name or die $!;
    }`,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.notEqual(scan(t, "", "", true).status, 0);
});

test("a file disappears after discovery or just before ownership changes", (t) => {
  for (const before of ["my ($dev,", "unless (lchown"]) {
    const result = scan(t, before, 'unlink $name if $name eq "temporary";');
    assert.equal(result.status, 0, result.stderr);
  }
  // The same branch must propagate every other error.
  for (const errno of ["EACCES", "ENOSPC", "ENOTDIR"]) {
    const result = scan(
      t,
      "unless (lchown",
      `
      use Errno qw(${errno});
      no warnings "redefine";
      local *lchown = sub { $! = ${errno}; return undef } if $name eq "temporary";`,
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Cannot change owner of temporary/);
  }
});

test("the two update lists never enter a running bot home and still see its neighbors", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "live-home-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const live = ["homes/bot", "homes/one's [team]*"];
  for (const dir of [...live, "homes/bot2", "homes/one's team"]) {
    mkdirSync(join(cwd, dir), { recursive: true });
    writeFileSync(join(cwd, dir, "file"), "");
  }
  const list = (folders) => {
    const result = spawnSync("bash", ["-ec", `${findOutsideHomes(folders)} -type f -print`], {
      cwd,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.split("\n").filter(Boolean).sort();
  };
  assert.deepEqual(list(live), ["./homes/bot2/file", "./homes/one's team/file"]);
  assert.equal(list([]).length, 4);
  assert.deepEqual(list([""]), []);
});
