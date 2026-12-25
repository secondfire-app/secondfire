import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { readBlocks } from "../secondfire/rehearsal/guide.mjs";
import { judgeFilesTouched, parseUpdate } from "../secondfire/update-lib.mjs";
import { losses, planMigrations } from "../secondfire/update-lib-database.mjs";
import { inventedInstall, root, writeCheckout } from "./secondfire-guide-shell.mjs";

const blocks = readBlocks("docs/secondfire/update-and-return.md");

test("no page starts the migrations of an install that exists without the list", () => {
  const page = readFileSync(`${root}docs/secondfire/CUTOVER.md`, "utf8");
  for (const section of page.split(/^## /m)) {
    // A new install has no earlier version to go back to.
    if (section.startsWith("Install\n")) continue;
    if (/\bup\b[^\n`]*\b(migrate|api|worker)\b/.test(section) || section.startsWith("Update"))
      assert.match(section, /RAKAZO_DEPLOYED_MIGRATIONS/, section.split("\n")[0]);
  }
});

test("the guide writes the list once, and passes every file of both versions", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "update-guide-"));
  try {
    const { bin, old, env } = inventedInstall(dir);
    const next = writeCheckout(path.join(dir, "new"));
    symlinkSync(`${root}scripts`, path.join(next, "scripts"));
    const nextEnv = path.join(dir, "next.env");
    writeFileSync(nextEnv, "KEPT=yes\nRAKAZO_DEPLOYED_MIGRATIONS=of_another_update", {
      mode: 0o600,
    });
    // A folder whose name begins like the checkout must not move with it.
    const host = `${old}-host`;
    const values = {
      ...{ DOCKER_NAME: "invented", NEW: next, OLD: old, HOST: host, NEW_ENV: nextEnv },
      ...{ OLD_ENV: env, BACKUPS: dir, PATH: `${bin}:${process.env.PATH}`, HOME: dir },
    };
    const script = `set -e\n${blocks.get("shell")}\n${blocks.get("list")}\n${blocks.get("list")}
printf 'FILE %s\\n' "\${UPDATE[@]}"`;
    const { status, stdout, stderr } = spawnSync("bash", ["-c", script], {
      ...{ encoding: "utf8", env: values },
    });
    assert.equal(status, 0, stderr);
    assert.equal(
      readFileSync(nextEnv, "utf8").replaceAll(/\n+/g, "\n"),
      "KEPT=yes\nRAKAZO_DEPLOYED_MIGRATIONS=0001_first,20260102000000_two,20260103000000_shared\n",
    );
    assert.equal(statSync(nextEnv).mode & 0o077, 0);
    const files = stdout.split("\n").filter((line) => line.startsWith("FILE /"));
    const [before, after] = [old, next].map((folder) =>
      files
        .filter((line) => line.startsWith(`FILE ${folder}/`))
        .map((line) => line.split(folder)[1]),
    );
    assert.ok(before.length > 5);
    assert.deepEqual(after, before);
    assert.equal(files.filter((line) => line.startsWith(`FILE ${host}/`)).length, 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("each version keeps its own files, and an option of the wrong script is refused", () => {
  const args = [
    ...["--expect-docker", "host", "--in-use", "--env-file", "old", "-f", "a", "-f", "b"],
    ...["--next", "--env-file", "new", "-f", "c", "--apply"],
  ];
  const opts = parseUpdate(args, { apply: false });
  assert.deepEqual([opts.inUse.envFile, opts.inUse.composeFiles], ["old", ["a", "b"]]);
  assert.deepEqual([opts.next.envFile, opts.next.composeFiles], ["new", ["c"]]);
  assert.equal(opts.apply, true);
  assert.throws(() => parseUpdate([...args, "--from-backup"], { apply: false }), /Unknown option/);
  assert.throws(() => parseUpdate(["-f", "a", ...args], { apply: false }), /--in-use or --next/);
  assert.throws(() => parseUpdate(args.slice(0, 9), { apply: false }), /After --next/);
});

test("a migration that removes something waits until the version in use has it too", () => {
  const plan = (inUse) =>
    planMigrations({ done: ["1"], inUse, next: ["1", "2-drop", "3"], deferred: ["2-drop"] });
  assert.deepEqual(plan(["1"]), { runs: ["3"], waits: ["2-drop"] });
  assert.deepEqual(plan(["1", "2-drop"]), { runs: ["2-drop", "3"], waits: [] });
});

test("only what the version in use needs closes the way back", () => {
  const shape = (more) => ({
    ...{ columns: { "public.notes.id": "integer", "public.notes.name": "text" }, names: [] },
    ...{ required: ["public.notes.id"], rules: [], queue: [], tables: [], ...more },
  });
  const rule = (columns) => ({ rules: [{ table: "public.notes", text: "UNIQUE (x)", columns }] });
  const { columns } = shape();
  const reasons = (more) => losses(shape(), shape(more));
  // New tables, new columns with a default and rules on them do not concern it.
  assert.deepEqual(reasons({ columns: { ...columns, "public.notes.size": "integer" } }), []);
  assert.deepEqual(reasons({ required: ["public.notes.id", "public.other.id"] }), []);
  assert.deepEqual(reasons(rule(["size"])), []);
  assert.match(reasons({ columns: { "public.notes.id": "integer" } })[0], /name is gone/);
  assert.match(reasons({ required: ["public.notes.id", "public.notes.size"] })[0], /now required/);
  assert.match(reasons(rule(["name"]))[0], /new rule/);
  assert.match(reasons({ queue: ["20"] })[0], /job queue/);
});

test("a changed file from before is found, and a new one is not taken for it", () => {
  const found = [
    ...["directory\t10.5\t.", "regular file\t30.5\t./new", "regular file\t10.5\t./old"],
    ...["regular empty file\t0.0\t./unknown", "directory\t10.5\t./emptied"],
  ];
  assert.deepEqual(judgeFilesTouched(found, 20), ["./old", "./unknown", "./emptied"]);
});
