// The 582-applied rehearsal: six removals stay waiting while later migrations run.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { KEPT_WAITING } from "../update/update-lib-kept.mjs";
import { parseUpdate, readCheck, readUpdate } from "../update-lib.mjs";
import { migrationFiles } from "./migration-files.mjs";
import { pilotLogin, releaseMigrations } from "./pending-drops.mjs";
import { apply, database, emptySite, file, secret, step } from "./small-install.mjs";
import {
  backups,
  between,
  databases,
  envFile,
  mustBe,
  project,
  sql,
  startAgain,
  update,
  VERSIONS,
} from "./small-update.mjs";

const onlyOwn = () => assert.deepEqual(databases(), [database, "postgres"]);

/** Runs and waits from the migration folders, not from the program under test. */
function planFromFolders(deployedNames) {
  const { folders } = migrationFiles();
  const deployed = new Set(deployedNames.split(","));
  const runs = [];
  const waits = [];
  for (const name of [...folders.keys()].sort()) {
    if (deployed.has(name)) continue;
    const first = readFileSync(folders.get(name), "utf8").split("\n", 1)[0] ?? "";
    if (first.startsWith("-- deferred")) waits.push(name);
    else runs.push(name);
  }
  return { runs, waits };
}

const dockerText = (args) => {
  const result = spawnSync("docker", args, { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
};

/** The new API dies during startup. The update goes back by itself. */
async function failDuringStart(args) {
  const child = spawn(process.execPath, ["scripts/secondfire/update-apply.mjs", ...args, apply], {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let text = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (part) => {
      text += part;
    });
  const closed = new Promise((resolve) => child.on("close", (code) => resolve(code)));
  const deadline = Date.now() + 360_000;
  try {
    while (child.exitCode === null && Date.now() < deadline) {
      const ids = dockerText([
        "ps",
        "-aq",
        "--filter",
        `label=com.docker.compose.project=${project}`,
        "--filter",
        "label=com.docker.compose.service=api",
      ])
        .split("\n")
        .filter(Boolean);
      for (const container of ids) {
        const image = dockerText(["inspect", "-f", "{{.Config.Image}}", container]);
        if (image.includes(":third")) dockerText(["rm", "-f", container]);
      }
      await sleep(200);
    }
  } finally {
    if (child.exitCode === null) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // The apply process has already ended.
      }
    }
  }
  const code = await closed;
  assert.equal(code, 1, text);
  assert.ok(!text.includes(secret), "update-apply printed a secret");
  assert.match(text, /Going back/);
  assert.match(text, /The site is open again/);
  return text;
}

function showPlan(text) {
  for (const line of text.split("\n"))
    if (/^Migrations (that run|that wait|finished)/.test(line)) console.log(`  ${line}`);
}

function assertSettingWarning(text, side) {
  assert.match(text, new RegExp(`Warning: ENCRYPTION_KEY changed on ${side}\\.`));
  assert.match(text, /It is an encryption key\./);
  assert.match(text, /The first return uses the images and continues\./);
  assert.doesNotMatch(text, /changed-after-the-update/);
}

function goForward(args) {
  update("check", args);
  update("apply", [...args, apply]);
}

/** Changes only the next environment file, and puts the old bytes back. */
export function spoil(envPath) {
  const saved = readFileSync(envPath, "utf8");
  if (!/^ENCRYPTION_KEY=/m.test(saved))
    throw new Error("The environment file has no ENCRYPTION_KEY.");
  writeFileSync(
    envPath,
    saved.replace(/^ENCRYPTION_KEY=.*$/m, "ENCRYPTION_KEY=changed-after-the-update"),
  );
  return () => writeFileSync(envPath, saved);
}

/** The backup keeps both sides, and nobody else can read either copy. */
export function protectedSettings() {
  const folders = readdirSync(backups)
    .filter((name) => name.startsWith("update-"))
    .sort();
  const latest = `${backups}/${folders.at(-1)}`;
  for (const side of ["settings", "settings-next"]) {
    const folder = `${latest}/${side}`;
    assert.equal(statSync(folder).mode & 0o777, 0o700, side);
    const names = readdirSync(folder);
    assert.ok(names.includes("list.txt"), side);
    for (const name of names) assert.equal(statSync(`${folder}/${name}`).mode & 0o777, 0o600, name);
  }
}

/** 582 applied, the six removals waiting, then the same returns on 0.50.0. */
export async function keptSix() {
  const count = () =>
    Number(
      sql(
        "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
      ),
    );
  const deployed = VERSIONS.first.deployed;
  const third = "20270328000000_secondfire_function_permissions";
  const { runs, waits } = planFromFolders(deployed);
  const finishedAfter = 582 + runs.length;
  const quoted = KEPT_WAITING.map((name) => `'${name}'`).join(", ");
  const dropsWaiting = () =>
    sql(
      `SELECT coalesce(string_agg(name, ',' ORDER BY name), '') FROM _deferred_migrations d
       WHERE name IN (${quoted})
         AND NOT EXISTS (
           SELECT FROM _prisma_migrations m
           WHERE m.migration_name = d.name AND m.finished_at IS NOT NULL AND m.rolled_back_at IS NULL
         )`,
    );
  const picture = () =>
    sql(
      `SELECT kind || '|' || n FROM (
         SELECT 'consent' AS kind, count(*)::text AS n FROM ai_data_decisions
         UNION ALL SELECT 'empty', count(*)::text FROM pilot_logins WHERE proof = ''
         UNION ALL SELECT 'grants', count(*)::text FROM "computer_allowance_grants"
         UNION ALL SELECT 'stored', count(*)::text FROM pilot_logins WHERE proof = 'seal-invented'
       ) s ORDER BY 1`,
    );
  const stillThere = () => {
    assert.equal(dropsWaiting(), KEPT_WAITING.join(","));
    assert.equal(
      sql("SELECT to_regclass('public.computer_allowance_grants')"),
      "computer_allowance_grants",
    );
    assert.equal(sql("SELECT to_regclass('public.tasks')"), "tasks");
    assert.equal(
      sql(
        "SELECT CASE WHEN attnotnull THEN 'required' ELSE 'nullable' END FROM pg_attribute WHERE attrelid = 'public.runs'::regclass AND attname = 'prompt' AND NOT attisdropped",
      ),
      "nullable",
    );
  };
  const exercise = (tag) => {
    // A thread needs exactly one owner. botId is unique, so each try uses its own bot.
    sql(`INSERT INTO bots (id, "userId", "spaceId", name, color, "updatedAt")
        VALUES ('bot-${tag}', 'u', 's', 'Bot ${tag}', 'blue', now());
      INSERT INTO threads (id, "spaceId", "botId", "userId") VALUES ('thread-${tag}', 's', 'bot-${tag}', 'u');
      INSERT INTO routines (id, "spaceId", "botId", "userId", name, prompt, crons, "createdAt", "updatedAt")
        VALUES ('routine-${tag}', 's', 'b', 'u', 'Morning ${tag}', 'Say hello', ARRAY[]::text[], now(), now());
      INSERT INTO runs (id, "spaceId", "botId", "threadId", "userId", status, trigger, "taskId", prompt, "createdAt", "updatedAt")
        VALUES ('run-${tag}', 's', 'b', 'thread-${tag}', 'u', 'queued', 'manual', 'task-${tag}', 'first prompt', now(), now());`);
    assert.equal(sql(`SELECT prompt FROM tasks WHERE id = 'task-${tag}'`), "first prompt");
    sql(`UPDATE runs SET prompt = 'second prompt', "updatedAt" = now() WHERE id = 'run-${tag}'`);
    assert.equal(sql(`SELECT prompt FROM tasks WHERE id = 'task-${tag}'`), "second prompt");
    sql(`INSERT INTO tasks (id, "spaceId", "threadId", "botId", "userId", status, prompt, "createdAt", "updatedAt")
        VALUES ('task-prior-${tag}', 's', 'thread-${tag}', 'b', 'u', 'queued', 'from the task', now(), now());
      INSERT INTO runs (id, "spaceId", "botId", "threadId", "userId", status, trigger, "taskId", prompt, "createdAt", "updatedAt")
        VALUES ('run-null-${tag}', 's', 'b', 'thread-${tag}', 'u', 'queued', 'manual', 'task-prior-${tag}', NULL, now(), now());`);
    assert.equal(sql(`SELECT prompt FROM runs WHERE id = 'run-null-${tag}'`), "from the task");
    sql(`DELETE FROM runs WHERE id = 'run-${tag}'`);
    assert.equal(sql(`SELECT count(*) FROM tasks WHERE id = 'task-${tag}'`), "0");
    sql(
      `UPDATE runs SET "routineId" = 'routine-${tag}', "updatedAt" = now() WHERE id = 'run-null-${tag}'`,
    );
    sql(`DELETE FROM routines WHERE id = 'routine-${tag}'`);
    const kept = sql(
      `SELECT ("routineId" IS NULL) AND ("homeRoutineAudience" IS NOT NULL) FROM runs WHERE id = 'run-null-${tag}'`,
    );
    assert.equal(kept, "t");
  };
  file("empty-site/index.html", "second site");
  const a = envFile("env-first", deployed);
  const b = envFile("env-b", deployed, { SECONDFIRE_SITE_DIR: emptySite });
  const next = envFile("env-kept", deployed);
  const ab = between("first", "first", { from: a, to: b });
  const jump = between("first", "third", { from: b, to: next });
  const record = () => readUpdate(parseUpdate(ab, {}));

  step("Invented grants, a consent and Pilot proofs, with 582 migrations finished");
  sql(`${pilotLogin}
    INSERT INTO vault_credentials(id,"userId",name,origin,auth,ciphertext,"updatedAt") VALUES
      ('v-empty','u','Empty','https://example.invalid','{}','fake',now()),
      ('v-stored','u','Stored','https://example.invalid','{}','fake',now());
    INSERT INTO pilot_logins(id,space_id,user_id,bot_id,credential_id,saved_at,site,activation,grant_id) VALUES
      ('empty-proof','s','u','b','v-empty',now(),'example.invalid','test','empty-proof'),
      ('stored-proof','s','u','b','v-stored',now(),'example.invalid','test','stored-proof');
    UPDATE pilot_logins SET proof = '' WHERE grant_id = 'empty-proof';
    UPDATE pilot_logins SET proof = 'seal-invented' WHERE grant_id = 'stored-proof';
    INSERT INTO space_members(id,"spaceId","organizationId","userId","createdAt")
      VALUES ('sm','s','demo','u',now());
    INSERT INTO ai_data_decisions("userId","spaceId","recipientKey",version,decision,revision)
      VALUES ('u','s','invented','2026-11-12','ALLOWED',1);
    INSERT INTO "computer_allowance_grants"(id,"organizationId","amountCents")
      VALUES ('grant-invented','demo',250);`);
  assert.equal(count(), 582);
  stillThere();
  const rows = picture();
  assert.equal(rows, "consent|1\nempty|1\ngrants|1\nstored|1");

  step("A list that also drops another migration is refused");
  const withoutThird = deployed
    .split(",")
    .filter((name) => name !== third)
    .join(",");
  update(
    "check",
    between("first", "third", { from: a, to: envFile("env-short", withoutThird) }),
    /is not the list/,
  );
  sql(`DELETE FROM _prisma_migrations WHERE migration_name = '${third}'`);
  sql(`INSERT INTO _deferred_migrations VALUES ('${third}')`);
  try {
    update(
      "check",
      between("first", "third", { from: a, to: envFile("env-three", withoutThird) }),
      /may run none/,
    );
  } finally {
    sql(`INSERT INTO _prisma_migrations VALUES ('${third}', NULL, now())`);
    sql(`DELETE FROM _deferred_migrations WHERE name = '${third}'`);
  }
  assert.equal(count(), 582);
  stillThere();

  step("A settings-only update leaves an earlier return, and the six stay waiting");
  goForward(ab);
  update("open", [...ab, apply]);
  assert.equal(count(), 582);
  stillThere();
  assert.equal(picture(), rows);

  step("New migrations run while the six stay waiting");
  const said = update("check", jump);
  assert.match(said, /Migrations finished: 582. Migrations waiting: 6./);
  assert.match(said, new RegExp(`Waiting: ${KEPT_WAITING.join(", ")}`));
  assert.match(said, /These stay waiting. They are already recorded and were never tried/);
  assert.match(said, /The earlier return stays possible/);
  assert.match(said, /--end-previous-return is not active/);
  assert.match(said, /Way back: open/);
  assert.doesNotMatch(said, /will close the previous return/);
  const checked = readCheck(parseUpdate(jump, {}));
  assert.equal(checked.closing ?? "", "");
  assert.deepEqual(checked.runs, runs);
  for (const name of KEPT_WAITING) assert.equal(checked.runs.includes(name), false);
  showPlan(said);

  step("The new version dies during startup and the update goes back");
  await failDuringStart(jump);
  assert.equal(count(), finishedAfter);
  mustBe("first", true);
  stillThere();
  assert.equal(picture(), rows);

  step("After the automatic return the same list runs nothing");
  const again = update("check", jump);
  showPlan(again);
  assert.match(again, /Migrations that run: none/);
  assert.match(
    again,
    new RegExp(`Migrations finished: ${finishedAfter}. Migrations waiting: ${waits.length}.`),
  );
  assert.doesNotMatch(again, /--end-previous-return/);
  assert.deepEqual(readCheck(parseUpdate(jump, {})).runs, []);

  step("A full list after the return names what to leave out");
  const full = releaseMigrations(migrationFiles().folders).known.join(",");
  const refused = update(
    "check",
    between("first", "third", { from: b, to: envFile("env-full", full) }),
    /does not match the migration registry/,
  );
  assert.match(refused, /Leave these names out/);
  assert.doesNotMatch(refused, /--end-previous-return/);
  for (const name of KEPT_WAITING) assert.match(refused, new RegExp(name));
  showPlan(refused);

  step("The retry runs no new migration and the six stay waiting");
  update("apply", [...jump, apply]);
  assert.equal(count(), finishedAfter);
  stillThere();
  assert.equal(picture(), rows);
  protectedSettings();
  const waitingAfter = sql(
    `SELECT coalesce(string_agg(d.name, ',' ORDER BY d.name), '') FROM _deferred_migrations d
     WHERE NOT EXISTS (
       SELECT FROM _prisma_migrations m
       WHERE m.migration_name = d.name AND m.finished_at IS NOT NULL AND m.rolled_back_at IS NULL
     )`,
  );
  assert.equal(waitingAfter, [...waits].sort().join(","));

  step("A changed setting does not stop the first return while the site is closed");
  const restoreClosed = spoil(next);
  const dry = update("return", jump);
  assertSettingWarning(dry, "the new version");
  assert.match(dry, /Would go back/);
  const fromBackup = update("return", [...jump, "--from-backup"]);
  assertSettingWarning(fromBackup, "the new version");
  assert.match(fromBackup, /Would go back/);
  mustBe("third", false);
  restoreClosed();
  const restoreInUse = spoil(b);
  const inUseDry = update("return", jump);
  assertSettingWarning(inUseDry, "the version in use");
  assert.match(inUseDry, /Would go back/);
  mustBe("third", false);
  restoreInUse();
  assert.match(update("open", [...jump, apply]), /The earlier return stays possible/);
  mustBe("third", true);
  for (let i = 0; i < 2; i += 1) startAgain("third", next);
  stillThere();
  assert.equal(picture(), rows);

  step("Runs and routines can be created, changed and deleted on 0.50.0");
  exercise("live");
  sql(`INSERT INTO organization (id, name, slug, "createdAt") VALUES ('other', 'Other', 'other', now());
    INSERT INTO "computer_allowance_grants" (id, "organizationId", "amountCents") VALUES ('other-grant', 'other', 10);
    DELETE FROM organization WHERE id = 'other';`);
  assert.equal(
    sql(`SELECT count(*) FROM "computer_allowance_grants" WHERE id = 'other-grant'`),
    "0",
  );
  sql(`INSERT INTO vault_credentials(id,"userId",name,origin,auth,ciphertext,"updatedAt")
      VALUES ('v-yes','u','Yes','https://example.invalid','{}','fake',now());
    INSERT INTO pilot_logins(id,space_id,user_id,bot_id,credential_id,saved_at,site,activation,grant_id)
      VALUES ('yes-row','s','u','b','v-yes',now(),'example.invalid','test','yes-row');
    UPDATE pilot_logins SET proof = 'temporary-seal' WHERE id = 'yes-row';
    UPDATE pilot_logins SET grant_id = 'fresh-yes' WHERE id = 'yes-row';`);
  assert.equal(
    sql(
      "SELECT CASE WHEN proof IS NULL THEN 'yes' ELSE 'no' END FROM pilot_logins WHERE grant_id = 'fresh-yes'",
    ),
    "yes",
  );

  step("A changed setting does not stop the first return while the site is open");
  const restoreOpen = spoil(next);
  assertSettingWarning(update("return", [...jump, apply]), "the new version");
  restoreOpen();
  mustBe("first", true);
  assert.equal(record().earlier.phase, "open");
  stillThere();
  assert.equal(picture(), rows);
  exercise("back");

  step("After that return the same list still runs nothing");
  const repeated = update("check", jump);
  showPlan(repeated);
  assert.match(repeated, /Migrations that run: none/);
  assert.match(
    repeated,
    new RegExp(`Migrations finished: ${finishedAfter}. Migrations waiting: ${waits.length}.`),
  );
  update("apply", [...jump, apply]);
  assert.equal(count(), finishedAfter);
  stillThere();
  update("return", [...jump, apply]);
  mustBe("first", true);
  update("return", [...ab, apply]);
  mustBe("first", true);
  update("return", ab, /no update to go back from/);
  onlyOwn();
}
