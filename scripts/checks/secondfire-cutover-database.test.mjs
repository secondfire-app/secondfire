import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { gitEnvironment } from "../git-environment.mjs";
import {
  databaseName,
  databaseOfFiles,
  requireDatabase,
} from "../secondfire/cutover-lib-database.mjs";
import { judgeFiles, requireStore } from "../secondfire/cutover-lib-files.mjs";
import {
  block,
  guide,
  IMAGE,
  inventedInstall,
  root,
  shell,
  writeCheckout,
} from "./secondfire-guide-shell.mjs";

const PASSWORD = "invented-password";
const address = (name, login = "rakazo_app") =>
  `postgres://${login}:${PASSWORD}@postgres:5432/${name}`;

test("an address of another shape names no database", () => {
  const read = (text) => databaseName(text, "rakazo_app", ["postgres", "old-postgres-1"]);
  assert.equal(read(address("in_use")), "in_use");
  assert.equal(read(`postgresql://rakazo_app:x@old-postgres-1/in_use?schema=public`), "in_use");
  for (const text of [
    undefined,
    "",
    address(""),
    address("a/b"),
    address("in use"),
    address("in_use", "somebody"),
    address("in_use").replace("@postgres", "@elsewhere"),
    address("in_use").replace("5432", "5433"),
    `${address("in_use")}?host=elsewhere`,
    `${address("in_use")}?dbname=other`,
    `${address("in_use")}?schema=other`,
    `${address("in_use")}#x`,
    "mysql://rakazo_app:x@postgres/in_use",
  ])
    assert.equal(read(text), undefined, text);
});

/** The settings name one database; a Compose file may write another one for some services. */
function stack({ settings, override = {}, user = "owner" }) {
  const services = { postgres: { environment: { POSTGRES_USER: user, POSTGRES_DB: settings } } };
  for (const name of ["migrate", "api", "worker"])
    services[name] = { environment: { DATABASE_URL: address(override[name] ?? settings) } };
  services.migrate.environment.DATABASE_MIGRATION_URL = address(override.migrate ?? settings, user);
  return { project: "new", services };
}

test("files that would move the app or its migration to another database are refused", () => {
  const inUse = { name: "in_use", owner: "owner" };
  const all = { migrate: "in_use", api: "in_use", worker: "in_use" };
  requireDatabase(stack({ settings: "in_use" }), inUse);
  requireDatabase(stack({ settings: "old", override: all }), inUse);
  const refused = (files, message) =>
    assert.throws(
      () => requireDatabase(files, inUse),
      (error) => message.test(error.message) && !error.message.includes(PASSWORD),
    );
  refused(stack({ settings: "old" }), /use the database "in_use", but .* would use "old"/);
  refused(
    stack({ settings: "old", override: { api: "in_use", worker: "in_use" } }),
    /Different databases .*old in DATABASE_MIGRATION_URL of migrate, in_use in DATABASE_URL of api/,
  );
  refused(stack({ settings: "in_use", user: "other" }), /POSTGRES_USER is not the one that owns/);
  const realtime = stack({ settings: "in_use" });
  realtime.services.api.environment.REALTIME_DATABASE_URL = address("old");
  refused(realtime, /old in REALTIME_DATABASE_URL of api/);
  const missing = stack({ settings: "in_use" });
  delete missing.services.worker.environment.DATABASE_URL;
  assert.throws(
    () => databaseOfFiles(missing),
    /not as expected .*: DATABASE_URL of worker\. .*rakazo_app/,
  );
});

test("attached files count as saved here only when they are all in the volume", () => {
  const judge = (known) =>
    judgeFiles({ external: 0, storeOn: false, local: 0, found: 0, folder: true, ...known });
  assert.equal(judge({ folder: false }).external, false);
  assert.throws(() => judge({ local: 2, folder: false }), /folder "artifacts" is missing/);
  assert.throws(() => judge({ local: 2 }), /none of them is there/);
  assert.match(judge({ local: 3, found: 2 }).text, /1 more should be there but are missing/);
  // The store is on but still empty, or it is off while rows point to it.
  for (const known of [{ storeOn: true }, { external: 1, local: 2, found: 2 }]) {
    assert.equal(judge(known).external, true);
    assert.match(judge(known).text, /No script here saves them/);
  }
});

test("files that would move the app to another store are refused", () => {
  const files = (bucket) => {
    const found = stack({ settings: "in_use" });
    for (const service of ["api", "worker"])
      found.services[service].environment.OBJECT_STORAGE_BUCKET = bucket;
    return found;
  };
  const running = (bucket) => [
    { OBJECT_STORAGE_BUCKET: bucket },
    { OBJECT_STORAGE_BUCKET: bucket },
  ];
  requireStore(files(null), running(" "));
  requireStore(files("invented"), running("invented "));
  for (const [next, now] of [
    [null, "invented"],
    ["invented", ""],
    ["other", "invented"],
  ])
    assert.throws(
      () => requireStore(files(next), running(now)),
      (error) => /same store/.test(error.message) && !error.message.includes("invented"),
    );
});

const inFolder = (use) => {
  const folder = mkdtempSync(path.join(tmpdir(), "secondfire-guide-"));
  try {
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
};

/**
 * Runs the shell of the guide on an invented install, and then `script`. An interactive shell goes
 * on with the next line after an error, as when a person pastes the block.
 */
function runShell({ install, ...values }, script, { cwd = root, interactive = false } = {}) {
  const all = {
    DOCKER_NAME: "invented",
    PREVIOUS: "project",
    NEW: root,
    TOOLS: root,
    OLD: install.old,
    OLD_ENV: install.env,
  };
  const assignments = Object.entries({ ...all, ...values }).map(
    ([key, value]) => `${key}='${value}'`,
  );
  const text = `${assignments.join("\n")}\n${shell}\n${script}\n`;
  return spawnSync("bash", interactive ? ["--norc", "--noprofile", "-i"] : ["-c", text], {
    input: text,
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${install.bin}:${process.env.PATH}`,
      HISTFILE: "",
      // What an earlier attempt left must not outlive a refusal.
      RAKAZO_DEPLOYED_MIGRATIONS: "earlier",
    },
  });
}

test("the shell of the guide keeps the backups private and sees a failure inside a pipe", () =>
  inFolder((folder) => {
    const install = inventedInstall(folder);
    const { status, stdout, stderr } = runShell(
      { install },
      `DB_OWNER=o DB_NAME=in_use
dump old > '${folder}/before.dump'
false | sql old || echo "seen"`,
    );
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^OK$[\s\S]*^seen$/m);
    assert.equal(statSync(path.join(folder, "before.dump")).mode & 0o777, 0o600);
  }));

/** What the person sees, and what migrate would get. The shell must live on in every case. */
function prepare(values, cwd) {
  const { status, stdout, stderr } = runShell(
    values,
    `sh -c 'echo "applied: \${RAKAZO_DEPLOYED_MIGRATIONS-none}"'`,
    { cwd },
  );
  assert.equal(status, 0, stderr);
  return { stdout, stderr };
}
const APPLIED = /^OK\napplied: 0001_first,20260102000000_two,20260103000000_shared$/m;
function refused(values, message) {
  const { stdout, stderr } = prepare(values);
  assert.equal(stdout, "applied: \n");
  assert.match(stderr, message);
}

test("migrate is told what the version in use applied, so nothing it reads is dropped", () =>
  inFolder((folder) => {
    const install = inventedInstall(folder);
    assert.match(prepare({ install }).stdout, APPLIED);
    refused({ install, OLD: "/nowhere" }, /STOPPED: .*no folder "\/nowhere"/);
    refused({ install, DOCKER_NAME: "another" }, /Docker of "invented", not of "another"/);
  }));

test("a relative folder is the one the person means", () =>
  inFolder((folder) => {
    const install = inventedInstall(folder);
    symlinkSync(root, path.join(folder, "new"));
    assert.match(
      prepare({ install, NEW: "new", TOOLS: "new", OLD: "old" }, folder).stdout,
      APPLIED,
    );
  }));

const head = () =>
  spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim();

test("OLD and NEW cannot be the same folder", () =>
  inFolder((folder) => {
    const install = inventedInstall(folder);
    refused({ install, OLD: root }, /OLD and NEW are the same folder/);
    symlinkSync(root, path.join(folder, "same"));
    refused({ install, OLD: path.join(folder, "same") }, /OLD and NEW are the same folder/);
  }));

test("a second copy of the new version does not pass for the one in use", () =>
  inFolder((folder) => {
    const install = inventedInstall(folder);
    // It has all that the version in use has, and a migration more.
    const later = "packages/db/prisma/migrations/20260104000000_drop";
    mkdirSync(path.join(install.old, later));
    writeFileSync(path.join(install.old, later, "migration.sql"), "-- deferred\n");
    refused({ install }, /not a whole copy .*of another version: 1 \(20260104000000_drop\)/);
    // The environment file can be of the new version too: what runs says so, or its commit.
    const running = inventedInstall(path.join(folder, "a"), { running: "sha256:other" });
    refused({ install: running }, /project-api-1 does not run "invented\/app:previous"/);
    const closed = inventedInstall(path.join(folder, "b"), { running: "", commit: head() });
    refused({ install: closed }, /the image of the new version in NEW/);
  }));

test("a checkout that is not whole, or at another commit, is refused", () =>
  inFolder((folder) => {
    const install = inventedInstall(folder, { commit: "a".repeat(40) });
    for (const [kept, message] of [
      ["packages/db/prisma/migrations", /missing: 1 \(20260102000000_two\); changed: 1 /],
      ["packages/own/migrations", /missing: 1 \(0001_first\)\./],
    ])
      refused({ install, OLD: writeCheckout(path.join(folder, kept), [kept]) }, message);
    const git = (...args) =>
      spawnSync(
        "git",
        ["-C", install.old, "-c", "user.name=x", "-c", "user.email=x@example.com", ...args],
        { env: gitEnvironment() },
      );
    git("init", "-q");
    git("commit", "-q", "--allow-empty", "--no-gpg-sign", "--no-verify", "-m", "x");
    refused({ install }, /OLD is at the commit [0-9a-f]{40}, but .* was built from a{40}/);
  }));

test("the shell can be prepared again when the site is closed and the containers are gone", () =>
  inFolder((folder) => {
    const install = inventedInstall(folder, { running: "" });
    const { stdout, stderr } = prepare({ install });
    assert.match(stdout, APPLIED);
    assert.match(stderr, /has no containers any more, so .* "invented\/app:previous"/);
    // The new version, already on the new project, changes nothing.
    const target = { running: "", target: "sha256:new", targetCommit: head() };
    const later = prepare({ install: inventedInstall(path.join(folder, "later"), target) });
    assert.match(later.stdout, APPLIED);
    assert.match(later.stderr, /has no containers any more/);
  }));

test("images that are older than the scripts still count as the new version", () =>
  inFolder((folder) => {
    const next = path.join(folder, "next");
    mkdirSync(next);
    const git = (...args) =>
      spawnSync(
        "git",
        ["-C", next, "-c", "user.name=x", "-c", "user.email=x@example.com", ...args],
        { env: gitEnvironment(), encoding: "utf8" },
      ).stdout.trim();
    git("init", "-q");
    git("commit", "-q", "--allow-empty", "--no-gpg-sign", "--no-verify", "-m", "x");
    const commit = git("rev-parse", "HEAD");
    // Closed, with the new version already on the new project, or named by mistake in OLD_ENV.
    const target = { running: "", target: "sha256:new", targetCommit: commit };
    const closed = inventedInstall(path.join(folder, "closed"), target);
    assert.match(prepare({ install: closed, NEW: next }).stdout, APPLIED);
    const wrong = inventedInstall(path.join(folder, "wrong"), { running: "", commit });
    refused({ install: wrong, NEW: next }, /the image of the new version in NEW/);
    refused({ install: closed, NEW: "/nowhere" }, /no folder "\/nowhere"/);
  }));

test("going forward again, the previous version is checked where it runs", () =>
  inFolder((folder) => {
    const install = (name, target) =>
      inventedInstall(path.join(folder, name), { running: "", target });
    const { stdout, stderr } = prepare({ install: install("same", IMAGE) });
    assert.match(stdout, APPLIED);
    assert.doesNotMatch(stderr, /has no containers any more/);
    refused({ install: install("other", "sha256:other") }, /secondfire-api-1 does not run "/);
  }));

test("an install that already has the new name is told that this guide is not for it", () =>
  inFolder((folder) => {
    const install = inventedInstall(folder, { running: "", target: IMAGE });
    refused(
      { install, PREVIOUS: "secondfire" },
      /already called "secondfire"\. .* do not update one that already has it/,
    );
  }));

test("an answer without a list is not OK", () =>
  inFolder((folder) => {
    const install = inventedInstall(folder);
    const scripts = path.join(folder, "silent/scripts/secondfire");
    mkdirSync(scripts, { recursive: true });
    writeFileSync(path.join(scripts, "cutover-previous-version.mjs"), "");
    assert.equal(prepare({ install, TOOLS: path.join(folder, "silent") }).stdout, "applied: \n");
  }));

// The api needs migrate, so these all start it, some through a script.
for (const name of [
  "migrate",
  "switch",
  "open",
  "forward-migrate",
  "forward-start",
  "forward-open",
])
  test(`"${name}" starts nothing while the version in use is not known`, () =>
    inFolder((folder) => {
      const started = (values, before = "") => {
        const install = inventedInstall(path.join(folder, `${values.OLD ?? "right"}${before}`));
        const { stdout } = runShell(
          { install, ...values },
          `${before}\nDB_OWNER=o DB_NAME=in_use\n${block(name)}\necho alive`,
          { interactive: true },
        );
        assert.match(stdout, /^alive$/m);
        return readFileSync(path.join(install.env, "../started"), "utf8");
      };
      assert.match(started({}), /^0001_first,\S+ (docker .* up .* migrate|node .*cutover-)/m);
      assert.equal(started({ OLD: "/nowhere" }), "");
      assert.equal(started({}, "unset RAKAZO_DEPLOYED_MIGRATIONS"), "");
    }));

test("the commands of the guide stop until the database was found", () => {
  const [functions] = /^find_database\(\)[\s\S]*?^dump\(\).*$/m.exec(guide);
  const run = (script) =>
    spawnSync("bash", ["-c", `NEW=.\nold() { echo "old $*"; }\n${functions}\n${script}`], {
      encoding: "utf8",
    });
  for (const command of ["sql", "dump"]) {
    const { status, stdout } = run(`${command} old`);
    assert.notEqual(status, 0);
    assert.equal(stdout, "");
    assert.match(run(`DB_OWNER=o DB_NAME=in_use\n${command} old`).stdout, /-U o -d in_use/);
  }
  // A search that fails must not leave the name of an earlier one.
  const { stdout } = run(
    'DB_OWNER=o DB_NAME=earlier\nnode() { return 1; }\nfind_database || echo "left: ${DB_NAME-none}"',
  );
  assert.equal(stdout, "left: none\n");
});
