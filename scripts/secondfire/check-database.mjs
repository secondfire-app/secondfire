// Offline rehearsal. Run at the repository root with a cached PostgreSQL 18 image, and the name of
// the Docker to use in EXPECT_DOCKER.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { expectDocker } from "./cutover-lib.mjs";
import { checkPendingDrops } from "./rehearsal/pending-drops.mjs";
import { judge, planMigrations, readShape } from "./update-lib-database.mjs";

expectDocker(process.env.EXPECT_DOCKER);

const migration = "20270309000000_secondfire_database";
const previous = "koala";
const current = "secondfire";
const folders = new Map();
// Migrations dated from the rename on. A host can apply them before or after it, and the return
// window needs the previous release to start with them in place.
const windowed = [];
// Those among them that remove what the previous release reads. The install holds them back until
// that release can no longer start again, so they come after the return window.
const deferred = [];
for (const root of ["packages/db/prisma/migrations", "packages/secondfire/migrations"]) {
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const overlay = folders.has(dir.name);
    folders.set(dir.name, `${root}/${dir.name}/migration.sql`);
    if (overlay) continue;
    if (dir.name < migration.slice(0, 14) || dir.name === migration) continue;
    const held = readFileSync(folders.get(dir.name), "utf8").startsWith("-- deferred");
    (held ? deferred : windowed).push(dir.name);
  }
}
windowed.sort();
deferred.sort();
const forward = readFileSync(folders.get(migration), "utf8");
const inverse = execFileSync(process.execPath, ["scripts/secondfire/database-rollback.mjs"], {
  encoding: "utf8",
});
// Saved from the upstream release, so the check needs no upstream tag or branch.
const release = JSON.parse(readFileSync("scripts/secondfire/release-migrations.json", "utf8"));
const fingerprint = createHash("sha256")
  .update(`${release.migrations.join("\n")}\n`)
  .digest("hex");
assert.equal(fingerprint, release.sha256, "release-migrations.json was edited");
const released = new Set(release.migrations);
const names = [...folders.keys()].sort().filter((name) => name < migration);
const history = (name) => `INSERT INTO _prisma_migrations VALUES ('${name}',null,now());`;
const apply = (order) =>
  order
    .map((name) => {
      const path = folders.get(name);
      const sql = readFileSync(path, "utf8");
      // One simple-query message per migration, including CREATE INDEX CONCURRENTLY.
      return `SELECT $rehearsal$${sql}$rehearsal$\n\\gexec\n${history(name)}`;
    })
    .join("\n");
const install = (order) =>
  `CREATE TABLE _prisma_migrations(migration_name text, rolled_back_at timestamptz, finished_at timestamptz);\n${apply(order)}`;

const container = execFileSync(
  "docker",
  [
    "run",
    "--pull",
    "never",
    "--network",
    "none",
    "--tmpfs",
    "/var/lib/postgresql",
    "-e",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    "-d",
    "postgres:18",
  ],
  { encoding: "utf8" },
).trim();
function query(input, db = "fresh", role = "migrator", failure) {
  const result = spawnSync(
    "docker",
    ["exec", "-i", container, "psql", "-XAtqv", "ON_ERROR_STOP=1", "-U", role, db],
    { input, encoding: "utf8", maxBuffer: 16 << 20 },
  );
  if (failure) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, failure);
  } else if (result.status !== 0) throw result.error ?? new Error(result.stderr);
  return result.stdout.trim();
}
function schema(db) {
  return execFileSync(
    "docker",
    ["exec", container, "pg_dump", "-U", "migrator", "--schema-only", db],
    { encoding: "utf8", maxBuffer: 32 << 20 },
  ).replace(/^\\(?:un)?restrict .*$/gm, "");
}

// Compare schema-only dumps across migration paths, including indexes, triggers and grants.
function checkTaskReturn() {
  const next = [...folders.keys()].sort();
  // After March 18 the active 0.44.1 line includes only the phone and Pilot changes.
  const prior = next.filter(
    (name) =>
      name < "20270319" ||
      (name <= "20270324000000_pilot_one_name_for_a_yes" && /_(phone|pilot)_/.test(name)),
  );
  const bridge = [
    "20270322000001_secondfire_keep_return",
    "20270320000002_secondfire_callback_rule",
  ];
  query(
    "CREATE DATABASE prior OWNER migrator; CREATE DATABASE clean OWNER migrator; CREATE DATABASE reference OWNER migrator;",
    "postgres",
    "postgres",
  );
  query(install(prior), "prior");
  const database = { postgres: container, owner: "migrator", name: "prior" };
  const needs = readShape(database);
  const first = planMigrations({ done: prior, inUse: prior, next, deferred });
  console.log(`0.44.1: apply ${first.runs.length}, defer ${first.waits.length}`);
  query(apply(first.runs), "prior");
  assert.deepEqual(judge(database, needs), [], "the first upgrade must keep the way back open");
  const second = planMigrations({ done: [...prior, ...first.runs], inUse: next, next, deferred });
  query(apply(second.runs), "prior");

  query(install(next.filter((name) => !bridge.includes(name))), "reference");
  query(install(next), "clean");
  const expected = schema("reference");
  for (const db of ["clean", "prior"])
    assert.ok(schema(db) === expected, `${db} left a different schema after task retirement`);
}

function privacy(prefix, db = "fresh") {
  const check = `SELECT ${prefix}_pilot_space_visible('private'), (SELECT count(*) FROM ${prefix}_pilot_memory_entries), (SELECT count(*) FROM ${prefix}_pilot_chats);`;
  assert.equal(
    query(
      `SET app.space_id='private'; SET app.user_id='ada'; ${check} SET app.user_id='ivo'; ${check} SET app.user_id='guest'; ${check}`,
      db,
      "rakazo_app",
    ),
    "t|1|1\nf|0|0\nf|0|0",
  );
}
function snapshot(prefix) {
  // Compare OIDs as well as definitions so drop/recreate cannot silently pass.
  return query(`
    SELECT oid,relowner,relacl,relrowsecurity,relforcerowsecurity,relfilenode FROM pg_class WHERE relnamespace='public'::regnamespace ORDER BY oid;
    SELECT oid,proowner,proacl,proconfig,prosecdef,provolatile,prorettype,proisstrict,proparallel,proleakproof FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid;
    SELECT oid,polrelid,polcmd,polpermissive,polroles,pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid) FROM pg_policy ORDER BY oid;
    SELECT oid,convalidated,pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY oid;
    SELECT oid,tgenabled,pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal ORDER BY oid;
    SELECT format('SELECT %s, count(*) FROM public.%I',oid,relname) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND starts_with(relname,'${prefix}_') AND relname !~ '^secondfire_(freefall_|pilot_(bots|confirmations|stops|runs|stop_runs|burned_starts)$)' ORDER BY oid
    \\gexec`).replaceAll(`${previous}_`, "secondfire_");
}
try {
  execFileSync(
    "docker",
    ["exec", container, "sh", "-ec", "until pg_isready -h 127.0.0.1 -U postgres; do sleep 1; done"],
    { timeout: 30000 },
  );
  query(
    `CREATE ROLE rakazo_app LOGIN; CREATE ROLE migrator LOGIN; CREATE DATABASE fresh OWNER migrator; CREATE DATABASE upgrade OWNER migrator; CREATE DATABASE late OWNER migrator;`,
    "postgres",
    "postgres",
  );
  query(install(names));
  const atRelease = names.filter((name) => released.has(name));
  assert.equal(atRelease.length, released.size);
  query(install([...atRelease, ...names.filter((name) => !released.has(name))]), "upgrade");
  query(
    readFileSync("scripts/secondfire/database-fixture.sql", "utf8").replaceAll(
      "secondfire_",
      `${previous}_`,
    ),
  );
  privacy(previous);
  const before = snapshot(previous);
  const original = schema("fresh");
  query(
    `CREATE TABLE ${previous}_unexpected(id int);\n${forward}`,
    "fresh",
    "migrator",
    /Unexpected or missing TABLE/,
  );
  query(
    `DROP TABLE ${previous}_unexpected; ALTER VIEW ${previous}_pilot_memory_current RENAME TO missing;`,
  );
  query(forward, "fresh", "migrator", /Unexpected or missing VIEW/);
  query(`ALTER VIEW missing RENAME TO ${previous}_pilot_memory_current;`);
  query(
    forward.replace(
      "FOREACH fn IN ARRAY functions LOOP",
      "RAISE EXCEPTION 'interrupted';" + " FOREACH fn IN ARRAY functions LOOP",
    ),
    "fresh",
    "migrator",
    /interrupted/,
  );
  assert.ok(original === schema("fresh"), "partial DDL survived an interruption");
  console.log(query(`\\timing on\n${forward}\n${history(migration)}`));
  assert.equal(snapshot(current), before);
  assert.equal(
    query(`SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND replace(prosrc,'${previous}.memory.sync','') LIKE '%${previous}%';
    SELECT count(*) FROM pg_type WHERE typnamespace='public'::regnamespace AND typname LIKE '%${previous}%';`),
    "0\n0",
  );
  assert.equal(
    query(`BEGIN;
    CREATE SCHEMA graphile_worker;
    CREATE TEMP TABLE jobs(task text, key text);
    CREATE FUNCTION graphile_worker.add_job(text,json,run_at timestamptz,job_key text) RETURNS void LANGUAGE sql AS 'INSERT INTO pg_temp.jobs VALUES ($1,$4)';
    SELECT secondfire_queue_memory_sync('demo',30);
    SELECT task,key FROM jobs;
    ROLLBACK;`),
    `${previous}.memory.sync|org-memory-sync:demo`,
  );
  privacy(current);
  assert.equal(
    query(
      `SELECT count(*) FROM pg_proc WHERE prosrc LIKE '%secondfire.memory.sync%' AND prosrc LIKE '%${previous}.memory.sync%'; SELECT count(*) FROM pg_proc WHERE prosrc LIKE '%graphile_worker.add_job(''${previous}.memory.sync''%';`,
    ),
    "4\n1",
  );
  query(
    `INSERT INTO secondfire_pilot_memory_entries(id,space_id,author_id,kind) VALUES (gen_random_uuid(),'private','ada','rule');`,
  );
  query(inverse);
  assert.equal(
    query(
      `SELECT count(*) FROM ${previous}_pilot_memory_entries; SELECT count(*) FROM _prisma_migrations WHERE migration_name='${migration}' AND rolled_back_at IS NOT NULL;`,
    ),
    "2\n1",
  );
  assert.ok(original === schema("fresh"), "rollback changed original definitions");
  for (const db of ["fresh", "upgrade"]) query(`${forward}\n${history(migration)}`, db);
  assert.equal(query("SELECT count(*) FROM secondfire_pilot_memory_entries"), "2");
  // v0.40.0 already has the routine reply columns. A clean install interleaves
  // the older Freefall migrations first. Compare definitions, not physical order.
  const logical = (db) =>
    schema(db).replace(/CREATE TABLE public\.runs \(\n([\s\S]*?)\n\);/, (_, columns) =>
      columns.split(",\n").sort().join(",\n"),
    );
  assert.ok(logical("fresh") === logical("upgrade"), "fresh and upgraded schemas differ");

  // Name order: the ones sorting before the rename are already in "fresh" and "upgrade".
  for (const db of ["fresh", "upgrade"])
    query(apply(windowed.filter((name) => name > migration)), db);
  checkTaskReturn();
  checkPendingDrops({ container, folders, install, apply, query });

  // The other order: the host is on the rename already and gets every windowed migration after it.
  query(install(names.filter((name) => !windowed.includes(name))), "late");
  query(
    readFileSync("scripts/secondfire/database-fixture.sql", "utf8").replaceAll(
      "secondfire_",
      `${previous}_`,
    ),
    "late",
  );
  const columns = (db) =>
    query(
      `SELECT table_name, column_name, data_type, is_nullable, column_default IS NOT NULL FROM information_schema.columns
      WHERE table_schema='public' AND table_name NOT LIKE '${current}_%' ORDER BY 1,2`,
      db,
    ).split("\n");
  query(`${forward}\n${history(migration)}`, "late");
  const beforeWindow = columns("late");
  query(apply(windowed), "late");
  assert.ok(logical("late") === logical("fresh"), "the order around the rename changes the schema");

  // The previous release knows none of them: it must still find its columns and may omit new ones.
  const afterWindow = columns("late");
  const kept = new Set(afterWindow);
  assert.deepEqual(
    beforeWindow.filter((column) => !kept.has(column)),
    [],
    "a windowed migration changes a column of the previous release",
  );
  const known = new Set(beforeWindow);
  const knownTables = new Set(beforeWindow.map((column) => column.split("|")[0]));
  assert.deepEqual(
    afterWindow.filter(
      (column) =>
        !known.has(column) && knownTables.has(column.split("|")[0]) && column.endsWith("|NO|f"),
    ),
    [],
    "a windowed migration adds a required column that the previous release does not write",
  );

  // Go back with every windowed migration in place, then install again.
  const installed = schema("late");
  query(inverse, "late");
  privacy(previous, "late");
  query(`${forward}\n${history(migration)}`, "late");
  assert.ok(installed === schema("late"), "rollback and reinstall changed definitions");
  privacy(current, "late");

  // An interrupted worker must leave a usable source for its next attempt.
  const dropBoards = "20270316010000_drop_legacy_boards";
  query(
    `INSERT INTO boards (id, "spaceId", "updatedAt") VALUES ('pending', 'private', now());
     INSERT INTO tickets (id, "spaceId", "boardId", number, title, "updatedAt")
       VALUES ('pending', 'private', 'pending', 1, 'Uncopied', now());
     INSERT INTO ticket_comments (id, "spaceId", "ticketId", body, "updatedAt")
       VALUES ('pending', 'private', 'pending', 'Keep me', now());`,
    "late",
  );
  query(apply([dropBoards]), "late", "migrator", /uncopied or changed tickets/);
  assert.equal(
    query(
      `SELECT c.body FROM ticket_comments c JOIN tickets t ON t.id = c."ticketId"
       JOIN boards b ON b.id = t."boardId" WHERE b.id = 'pending'`,
      "late",
    ),
    "Keep me",
  );
  query("DELETE FROM boards WHERE id = 'pending'", "late");

  // The install after the window: the deferred ones must still apply, in either order.
  if (deferred.length) {
    for (const db of ["fresh", "late"]) query(apply(deferred), db);
    assert.ok(installed !== schema("late"), "a deferred migration changes nothing");
    assert.ok(logical("late") === logical("fresh"), "the deferred migrations differ by order");
  }
  console.log(
    `Verified ${names.length + 1} migrations, including ${released.size} from ${release.release}, and ${windowed.length} around the rename in both orders, with ${deferred.length} deferred past the return`,
  );
} finally {
  execFileSync("docker", ["rm", "-f", "-v", container]);
}
