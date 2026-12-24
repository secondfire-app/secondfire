import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  databaseName,
  databaseOfFiles,
  requireDatabase,
} from "../secondfire/cutover-lib-database.mjs";
import { judgeFiles, requireStore } from "../secondfire/cutover-lib-files.mjs";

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

const guide = readFileSync(
  fileURLToPath(new URL("../../docs/secondfire/install-and-rollback.md", import.meta.url)),
  "utf8",
);

test("the shell of the guide keeps the backups private and sees a failure inside a pipe", () => {
  const [, shell] = /^```bash shell\n([\s\S]*?)^```$/m.exec(guide);
  const folder = mkdtempSync(path.join(tmpdir(), "secondfire-guide-"));
  try {
    const { status, stdout, stderr } = spawnSync(
      "bash",
      [
        "-c",
        `umask 022
NEW=.
OLD=.
docker() { echo invented; }
DOCKER_NAME=invented
${shell}
DB_OWNER=o DB_NAME=in_use
dump old > "$1/before.dump"
false | sql old || echo "seen"`,
        "bash",
        folder,
      ],
      { encoding: "utf8" },
    );
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^OK$[\s\S]*^seen$/m);
    assert.equal(statSync(path.join(folder, "before.dump")).mode & 0o777, 0o600);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test("migrate is told what the version in use applied, so nothing it reads is dropped", () => {
  const [, shell] = /^```bash shell\n([\s\S]*?)^```$/m.exec(guide);
  const run = (old) =>
    spawnSync(
      "bash",
      [
        "-c",
        `NEW=. OLD=${old} DOCKER_NAME=invented
docker() { echo invented; }
${shell}
sh -c 'echo "applied: $RAKAZO_DEPLOYED_MIGRATIONS"'`,
      ],
      { encoding: "utf8" },
    ).stdout;
  const folder = mkdtempSync(path.join(tmpdir(), "secondfire-guide-"));
  try {
    mkdirSync(path.join(folder, "packages/db/prisma/migrations/20260101000000_one"), {
      recursive: true,
    });
    mkdirSync(path.join(folder, "packages/own/migrations/20260102000000_two"), { recursive: true });
    assert.match(run(folder), /^OK\napplied: 20260101000000_one,20260102000000_two$/m);
    assert.doesNotMatch(run("/nowhere"), /^OK$/m);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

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
