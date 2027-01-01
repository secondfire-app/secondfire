#!/usr/bin/env node
// Updates an invented install and brings it back, in every way that can go wrong. Needs what
// rehearsal/small-install.mjs needs, on Linux.
//
//   node scripts/secondfire/check-update.mjs <part>, where the parts are the names in "parts"
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { pilotLogin } from "./rehearsal/pending-drops.mjs";
import {
  apply,
  cleanUp,
  computer,
  database,
  dir,
  docker,
  emptySite,
  file,
  helperImage,
  id,
  inVolume,
  mustRun,
  mustWait,
  queueJob,
  running,
  secret,
  step,
} from "./rehearsal/small-install.mjs";
import {
  appdata,
  backups,
  between,
  databases,
  envFile,
  hasColumn,
  mustBe,
  names,
  now,
  project,
  siteMissing,
  sql,
  startAgain,
  startFirst,
  startUpdate,
  update,
  VERSIONS,
} from "./rehearsal/small-update.mjs";
import { GRANT_DROP, PROOF_DROP } from "./update/update-lib-drops.mjs";
import { KEPT_WAITING } from "./update/update-lib-kept.mjs";
import { parseUpdate, readCheck, readUpdate } from "./update-lib.mjs";

const without = "--accept-no-return";
const there = between("first", "second");
const write = (name) => sql(`INSERT INTO notes (name) VALUES ('${name}')`);
/** Nothing that the scripts make for themselves may stay. */
const onlyOwn = () => assert.deepEqual(databases(), [database, "postgres"]);
const asides = () => databases().filter((name) => name.startsWith(`${database}_aside_`));

const parts = {
  "kept-six": () => keptSix(),
  async forward() {
    step("Everything is checked with the site open, and nothing changes");
    assert.match(update("check", there), /Way back: open\./);
    assert.match(update("check", there), /wait for a later update.*: 20260202000000_drop_old/);
    update("apply", there);
    update("open", there, /No update is waiting/);
    update("return", there, /no update to go back from/);
    mustBe("first", true);
    assert.equal(hasColumn("colour"), false);
    onlyOwn();

    step("Closed, then back, then forward again");
    assert.match(update("apply", [...there, apply]), /changed no file from before/);
    mustBe("second", false);
    queueJob("routine");
    await mustWait("routine");
    assert.equal(hasColumn("colour"), true);
    assert.equal(hasColumn("old_choice"), true);
    update("apply", [...there, apply], /waiting for its test/);
    update("check", there, /waiting for its test/);
    update("return", there);
    mustBe("second", false);
    update("return", [...there, apply]);
    mustBe("first", true);
    assert.equal(names(), "ada,nora");
    write("on the first");
    // The same check does not count twice: the database has other migrations now.
    update("apply", [...there, apply], /were not checked on this database/);
    update("check", there);
    update("apply", [...there, apply]);
    update("open", there);
    // Every start runs migrate, so the list must still be there.
    envFile("env-first-second", undefined);
    update("open", [...there, apply], /RAKAZO_DEPLOYED_MIGRATIONS in .* is not the list/);
    envFile("env-first-second", "20260101000000_first");
    mustBe("second", false);
    queueJob("note");
    await mustWait("note");
    update("open", [...there, apply]);
    mustBe("second", true);
    await mustRun("note");

    step("Back after the site opened: what people wrote stays");
    write("on the second");
    update("return", [...there, apply]);
    mustBe("first", true);
    assert.equal(names(), "ada,nora,on the first,on the second");
    write("back");
    assert.equal(sql("SELECT old_choice FROM notes ORDER BY id DESC LIMIT 1"), "kept");
    onlyOwn();

    step("The next update removes what the version before this one read, and can go back too");
    update("check", there);
    for (const script of ["apply", "open"]) update(script, [...there, apply]);
    const next = between("second", "third");
    assert.match(update("check", next), /Way back: open\./);
    for (const script of ["apply", "open"]) update(script, [...next, apply]);
    assert.equal(hasColumn("old_choice"), false);
    write("on the third");
    update("return", [...next, apply]);
    mustBe("second", true);
    assert.equal(names(), "ada,nora,on the first,on the second,back,on the third");
    onlyOwn();

    step("The backup holds the settings, and nobody else can read it");
    const folder = `${backups}/${readdirSync(backups).sort()[0]}`;
    const saved = readFileSync(`${folder}/settings/list.txt`, "utf8");
    for (const name of ["env-first", "first.yml", "door.yml", "Caddyfile"])
      assert.ok(saved.includes(name), `${name} was not saved`);
    assert.match(readFileSync(`${folder}/roles.sql`, "utf8"), /CREATE ROLE postgres/);
    const shared = readdirSync(folder, { recursive: true }).filter(
      (name) => statSync(`${folder}/${name}`).mode & 0o077,
    );
    assert.deepEqual(shared, []);
  },

  drops() {
    const count = () =>
      Number(sql("SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL"));
    const kept = VERSIONS.first.deployed;
    const a = envFile("env-first", kept);
    file("empty-site/index.html", "second site");
    const b = envFile("env-b", kept, { SECONDFIRE_SITE_DIR: emptySite });
    const c = envFile("env-c", kept);
    const ab = between("first", "first", { from: a, to: b });
    const bc = between("first", "second", { from: b, to: c });
    const whole = between("first", "second", { from: b });
    const accepted = [...whole, "--end-previous-return"];
    const record = () => readUpdate(parseUpdate(ab, {}));
    const forward = (args) => {
      goForward(args);
      update("open", [...args, apply]);
    };
    step("0.47.1 keeps both drops waiting across two updates, including a settings-only change");
    assert.equal(count(), 586);
    forward(ab);
    update("check", whole, /--end-previous-return/);
    forward(bc);
    assert.equal(count(), 586);
    update("return", [...bc, apply]);
    assert.equal(record().earlier.phase, "open");
    update("check", whole, /--end-previous-return/);
    step("Repeating a return or mixing settings cannot consume the earlier return");
    for (const wrong of [
      bc,
      between("first", "first", { from: b, to: b }),
      between("first", "first", { from: a, to: c }),
    ])
      update("return", [...wrong, apply], /already undone/);
    mustBe("first", true);
    assert.equal(docker(["exec", `${id}-door`, "cat", "/srv/static/index.html"]), "second site");
    step("Late writes stop the closed migration and reopen the same version with its return");
    update("check", accepted);
    update("apply", [...whole, apply], /--end-previous-return/);
    sql(pilotLogin);
    sql("UPDATE pilot_logins SET proof = ''");
    update("apply", [...accepted, apply], /Pilot[\s\S]*The site is open again/);
    mustBe("first", true);
    assert.equal(count(), 586);
    assert.equal(sql("SELECT count(*) FROM pilot_logins WHERE proof = ''"), "1");
    update("check", accepted, /Pilot/);
    update("return", [...ab, apply]);
    mustBe("first", true);
    assert.equal(docker(["exec", `${id}-door`, "cat", "/srv/static/index.html"]), "hello");
    assert.equal(sql("SELECT count(*) FROM pilot_logins WHERE proof = ''"), "1");
    update("return", ab, /no update to go back from/);
    step("After reconciliation and explicit approval only the immediate return remains");
    sql("UPDATE pilot_logins SET proof = NULL");
    forward(ab);
    goForward(accepted);
    update("open", [...whole, apply]);
    assert.equal(count(), 588);
    update("return", [...whole, apply]);
    mustBe("first", true);
    update("return", ab, /no update to go back from/);
    assert.equal(count(), 588);
    assert.match(update("check", between("first", "third", { from: b })), /Way back: open/);
    onlyOwn();
  },

  kept() {
    const count = () =>
      Number(
        sql(
          "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
        ),
      );
    const deployed = VERSIONS.first.deployed;
    const third = "20270328000000_secondfire_function_permissions";
    const dropsWaiting = () =>
      sql(
        `SELECT coalesce(string_agg(name, ',' ORDER BY name), '') FROM _deferred_migrations d
         WHERE name IN ('${GRANT_DROP}', '${PROOF_DROP}')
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
      assert.equal(dropsWaiting(), `${GRANT_DROP},${PROOF_DROP}`);
      assert.equal(
        sql("SELECT to_regclass('public.computer_allowance_grants')"),
        "computer_allowance_grants",
      );
      assert.equal(
        sql(
          "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'pilot_logins' AND column_name = 'proof'",
        ),
        "1",
      );
      assert.equal(
        sql(
          "SELECT CASE WHEN attnotnull THEN 'required' ELSE 'nullable' END FROM pg_attribute WHERE attrelid = 'public.pilot_logins'::regclass AND attname = 'proof' AND NOT attisdropped",
        ),
        "nullable",
      );
    };
    file("empty-site/index.html", "second site");
    const a = envFile("env-first", deployed);
    const b = envFile("env-b", deployed, { SECONDFIRE_SITE_DIR: emptySite });
    const next = envFile("env-kept", deployed);
    const ab = between("first", "first", { from: a, to: b });
    const jump = between("first", "third", { from: b, to: next });
    const record = () => readUpdate(parseUpdate(ab, {}));

    step("Invented grants, a consent and Pilot proofs, including an empty one");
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
    assert.equal(count(), 586);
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
    assert.equal(count(), 586);
    stillThere();

    step("A settings-only update leaves an earlier return, and the two stay waiting");
    goForward(ab);
    update("open", [...ab, apply]);
    assert.equal(count(), 586);
    stillThere();
    assert.equal(picture(), rows);
    assert.equal(docker(["exec", `${id}-door`, "cat", "/srv/static/index.html"]), "second site");

    step("New migrations run while the two stay waiting, and the flag stays off");
    const flagged = update("check", [...jump, "--end-previous-return"]);
    assert.match(flagged, /These stay waiting. They are already recorded and were never tried/);
    assert.match(flagged, /--end-previous-return is not active/);
    assert.match(flagged, /Restoring that version's backup drops everything written after the backup/);
    assert.doesNotMatch(flagged, /will close the previous return/);
    const said = update("check", jump);
    assert.match(said, /These stay waiting. They are already recorded and were never tried/);
    assert.match(said, /The migrations that run do not name them/);
    assert.match(said, /The return to the version in use stays open/);
    assert.match(said, /The earlier return stays possible/);
    assert.match(said, /--end-previous-return is not active/);
    assert.match(said, /Migrations finished: 586. Migrations waiting: 2./);
    assert.match(said, /Way back: open/);
    assert.doesNotMatch(said, /will close the previous return/);
    assert.doesNotMatch(said, new RegExp(`Migrations that run:.*${GRANT_DROP}`));
    assert.doesNotMatch(said, new RegExp(`Migrations that run:.*${PROOF_DROP}`));
    const checked = readCheck(parseUpdate(jump, {}));
    assert.equal(checked.closing ?? "", "");
    assert.ok(checked.runs.length > 0);
    assert.equal(checked.runs.includes(GRANT_DROP), false);
    assert.equal(checked.runs.includes(PROOF_DROP), false);
    update("apply", [...jump, apply]);
    protectedSettings();
    step("A changed setting does not stop the first return while the site is closed");
    const restoreClosed = spoil(next);
    const dry = update("return", jump);
    assert.match(dry, /Warning: a setting changed after the update/);
    assert.match(dry, /Would go back/);
    const fromBackup = update("return", [...jump, "--from-backup"]);
    assert.match(fromBackup, /Warning: a setting changed after the update/);
    assert.match(fromBackup, /Would go back/);
    mustBe("third", false);
    restoreClosed();
    assert.match(update("open", [...jump, apply]), /The earlier return stays possible/);
    assert.ok(count() > 586);
    stillThere();
    assert.equal(picture(), rows);
    mustBe("third", true);

    step("Later starts keep the two waiting, and the limited role can write a login");
    for (let i = 0; i < 2; i += 1) startAgain("third", next);
    mustBe("third", true);
    stillThere();
    assert.equal(picture(), rows);
    sql(`INSERT INTO vault_credentials(id,"userId",name,origin,auth,ciphertext,"updatedAt")
      VALUES ('v-role','u','Role','https://example.invalid','{}','fake',now())`);
    assert.equal(sql("SELECT has_table_privilege('rakazo_app', 'public.pilot_logins', 'INSERT')"), "t");
    assert.equal(sql("SELECT has_table_privilege('rakazo_app', 'public.pilot_logins', 'SELECT')"), "t");
    // Later tables grant the role DML. Row security is what keeps grants operator-only.
    const limited = sql(`CREATE FUNCTION pg_temp.as_limited(statement text) RETURNS text
      LANGUAGE plpgsql AS $$
      DECLARE rows bigint;
      BEGIN
        EXECUTE 'SET LOCAL ROLE rakazo_app';
        BEGIN
          EXECUTE statement;
          GET DIAGNOSTICS rows = ROW_COUNT;
          RETURN 'ok ' || rows::text;
        EXCEPTION WHEN OTHERS THEN
          RETURN SQLSTATE;
        END;
      END $$;
      SELECT 'owner|' || count(*)::text FROM "computer_allowance_grants";
      SELECT 'seen|' || pg_temp.as_limited('SELECT 1 FROM "computer_allowance_grants"');
      SELECT 'write|' || pg_temp.as_limited($$INSERT INTO "computer_allowance_grants"(id,"organizationId","amountCents") VALUES ('nope','demo',1)$$);`);
    assert.match(limited, /^owner\|1\nseen\|ok 0\nwrite\|42501$/);
    const wrote = sql(`BEGIN;
      SET LOCAL ROLE rakazo_app;
      SELECT set_config('app.space_id', 's', true);
      SELECT set_config('app.user_id', 'u', true);
      INSERT INTO pilot_logins (id, space_id, user_id, bot_id, credential_id, saved_at, site, activation, grant_id)
        VALUES ('role-yes', 's', 'u', 'b', 'v-role', now(), 'example.invalid', 'test', 'role-yes');
      SELECT CASE WHEN proof IS NULL THEN 'yes' ELSE 'no' END FROM pilot_logins WHERE grant_id = 'role-yes';
      COMMIT;`);
    assert.equal(wrote.split("\n").at(-1), "yes");
    startAgain("third", next);
    stillThere();
    assert.equal(picture(), rows);
    assert.equal(
      sql("SELECT CASE WHEN proof IS NULL THEN 'yes' ELSE 'no' END FROM pilot_logins WHERE grant_id = 'role-yes'"),
      "yes",
    );
    assert.equal(sql('SELECT count(*) FROM "computer_allowance_grants"'), "1");

    step("A changed setting does not stop the first return while the site is open");
    const restoreOpen = spoil(next);
    assert.match(update("return", [...jump, apply]), /Warning: a setting changed after the update/);
    restoreOpen();
    mustBe("first", true);
    assert.equal(record().earlier.phase, "open");
    stillThere();
    assert.equal(picture(), rows);
    assert.equal(
      sql("SELECT CASE WHEN proof IS NULL THEN 'yes' ELSE 'no' END FROM pilot_logins WHERE grant_id = 'role-yes'"),
      "yes",
    );
    assert.equal(docker(["exec", `${id}-door`, "cat", "/srv/static/index.html"]), "second site");
    update("return", [...ab, apply]);
    mustBe("first", true);
    assert.equal(docker(["exec", `${id}-door`, "cat", "/srv/static/index.html"]), "hello");
    update("return", ab, /no update to go back from/);
    onlyOwn();
  },

  hold() {
    const drop = "20260202000000_drop_old_choice";
    const known = "20260101000000_first,20260201000000_colour,20260203000000_triggers";
    const env = envFile("env-hold");
    const to = (version, list) => between("second", version, { to: envFile("env-hold", list) });
    step("The update before held one migration back");
    goForward(there);
    update("open", [...there, apply]);
    write("on the second");

    step("A list that leaves out anything else is refused, and changes nothing");
    const refused = (list) => update("check", to("patch", list), /is not the list/);
    refused(known.replace("20260201000000_colour,", ""));
    refused(`${known},20260201000000_colour`);
    refused(`${known},${drop}_more`);
    sql(`DELETE FROM _deferred_migrations WHERE name = '${drop}'`);
    refused(known);
    sql(`INSERT INTO _deferred_migrations VALUES ('${drop}')`);
    update("check", to("third", known), /may run none. This one would run 20260401000000_size/);
    step("One that was tried and rolled back does not wait: it can have changed the database");
    sql(`INSERT INTO _prisma_migrations VALUES ('${drop}', NULL, now())`);
    update("check", to("patch", known), new RegExp(`somebody tried them.*: ${drop}`));
    sql(`DELETE FROM _prisma_migrations WHERE migration_name = '${drop}'`);
    mustBe("second", true);

    step("The next update keeps it waiting, also when the site starts again");
    const said = update("check", to("patch", known));
    assert.match(said, /Migrations that run: none/);
    assert.match(said, new RegExp(`runs no migration.*go on waiting.*: ${drop}`));
    assert.match(said, /Way back: open\./);
    // With another list than the one of the check, it would run what nobody tried.
    const other = [...to("patch", `${known},${drop}`), apply];
    update("apply", other, /were not checked on this database/);
    update("apply", [...to("patch", known), apply]);
    mustBe("patch", false);
    update("open", [...to("patch", `${known},${drop}`), apply], /is not the one of the test/);
    mustBe("patch", false);
    update("open", [...to("patch", known), apply]);
    for (let i = 0; i < 2; i += 1) startAgain("patch", env);
    mustBe("patch", true);
    assert.equal(hasColumn("old_choice"), true);
    write("on the patch");

    step("It goes back one update at a time, each with its own files");
    const pair = (from, version) => new RegExp(`went from "\\S+:${from}" to "\\S+:${version}"`);
    update("return", [...there, apply], pair("second", "patch"));
    mustBe("patch", true);
    update("return", [...to("patch", known), apply]);
    mustBe("second", true);
    // Repeated by mistake, it does not take one more step.
    for (const more of [[], [apply]])
      update("return", [...to("patch", known), ...more], pair("first", "second"));
    mustBe("second", true);
    // An update that was tried again and undone does not hide the one before either.
    goForward(to("patch", known));
    update("return", [...to("patch", known), apply]);
    assert.match(update("return", there), /Would go back from "open"/);
    update("return", [...there, apply]);
    mustBe("first", true);
    assert.equal(hasColumn("old_choice"), true);
    assert.equal(names(), "ada,nora,on the second,on the patch");
    update("return", [...there, apply], /no update to go back from/);
    goForward(there);
    update("open", [...there, apply]);

    step("With the whole list, an update runs it");
    const whole = to("patch", `${known},${drop}`);
    assert.match(update("check", whole), new RegExp(`Migrations that run: ${drop}`));
    for (const script of ["apply", "open"]) update(script, [...whole, apply]);
    assert.equal(hasColumn("old_choice"), false);
    onlyOwn();
  },

  "no-return"() {
    const reasons = {
      gone: /notes\.old_choice is gone/,
      type: /notes\.id changed from integer to bigint/,
      required: /notes\.size is now required/,
      unique: /notes has a new rule.*UNIQUE/,
      empty: /notes has a new rule.*CHECK \(\(extra IS NOT NULL\)\)/,
      pair: /notes has a new rule.*UNIQUE \(name, extra\)/,
      right: /rakazo_app may not INSERT in public\.notes any more/,
      function: /function public\.shout\(text\) text is gone/,
      value: /value loud of mood is gone/,
    };
    for (const [version, reason] of Object.entries(reasons)) {
      step(`An update that cannot be undone says so before it starts: ${version}`);
      const there = between("first", version);
      update("check", there, reason);
      update("apply", [...there, apply], /Only the owner can accept that/);
      mustBe("first", true);
      onlyOwn();
    }
    step("New columns that the version in use can leave empty do not close the way back");
    assert.match(update("check", between("first", "harmless")), /Way back: open\./);
    step("A new version that removes at its second start what must wait is refused");
    for (const version of ["forgets", "forgets-one"])
      update(
        "check",
        between("first", version),
        /did not hold back 20260202000000_drop_old_choice/,
      );
    mustBe("first", true);

    step("Values that the update changes are told, and do not close the way back");
    const words = update("check", between("first", "words"));
    assert.match(words, /changes what is already written in public\.notes/);
    assert.match(words, /Way back: open\./);

    const there = between("first", "gone");
    step("Accepted by the owner, it goes back by itself until the site opens");
    update("check", [...there, without]);
    update("apply", [...there, without, apply]);
    mustBe("gone", false);
    update("return", [...there, apply]);
    mustBe("first", true);
    assert.equal(names(), "ada,nora");
    assert.equal(hasColumn("old_choice"), true);
    assert.equal(asides().length, 1);

    step("After the site opened, only with the backup");
    update("check", [...there, without]);
    update("apply", [...there, without, apply]);
    update("open", [...there, apply]);
    write("on the new one");
    update("return", [...there, apply], /cannot use this database any more/);
    mustBe("gone", true);
    update("return", [...there, "--from-backup", apply]);
    mustBe("first", true);
    assert.equal(names(), "ada,nora");
    assert.equal(asides().length, 2);
    // Nothing is thrown away: what people wrote is in the database that was set aside.
    assert.equal(
      sql("SELECT string_agg(name, ',' ORDER BY id) FROM notes", asides().at(-1)),
      "ada,nora,on the new one",
    );
  },

  async failures() {
    step("Refusals that change nothing");
    const wrong = (name, deployed, more) =>
      between("first", "second", { to: envFile(`env-${name}`, deployed, more) });
    const known = "20260101000000_first";
    update("check", wrong("no-list"), /RAKAZO_DEPLOYED_MIGRATIONS in .* is not the list/);
    // A list that is only in the shell would be missing at the next start.
    const shell = { env: { RAKAZO_DEPLOYED_MIGRATIONS: known } };
    const { status, output } = startUpdate("check", wrong("no-list"), shell);
    assert.equal(status, 1, output);
    assert.match(output, /is not the list/);
    update("check", wrong("more", `${known},20260202000000_drop_old_choice`), /is not the list/);
    update("check", wrong("key", known, { ENCRYPTION_KEY: "other" }), /must keep their value/);
    update("check", wrong("db", known, { POSTGRES_DB: "other" }), /would use "other"/);
    // An app image is based on the same PostgreSQL release but has a different image id.
    update(
      "check",
      wrong("engine", known, { POSTGRES_IMAGE: `${id}-app:first` }),
      /POSTGRES_IMAGE/,
    );
    update("check", wrong("site", known, siteMissing), /missing or empty/);
    update("check", between("second", "third"), /are not those of the version in use/);
    update("check", between("first", "broken"), /migrate of .* failed on a copy/);
    update("apply", [...there, apply], /were not checked on this database/);
    sql("CREATE DATABASE restore_trial", "postgres");
    update("check", there, /"restore_trial" already exists/);
    sql("DROP DATABASE restore_trial", "postgres");
    sql("CREATE DATABASE update_trial", "postgres");
    update("check", there, /"update_trial" exists already, and is not of an update/);
    sql("DROP DATABASE update_trial", "postgres");
    mustBe("first", true);
    onlyOwn();

    step("A migration that fails halfway on the real database");
    const late = between("first", "late");
    update("check", [...late, without]);
    update("apply", [...late, without, apply], /only here[\s\S]*The site is open again/);
    mustBe("first", true);
    assert.equal(hasColumn("old_choice"), true);
    assert.equal(names(), "ada,nora");
    assert.equal(asides().length, 1);

    step("A new version that does not start");
    const sick = between("first", "sick");
    update("check", sick);
    update("apply", [...sick, apply], /The site is open again with the version from before/);
    mustBe("first", true);
    assert.equal(names(), "ada,nora");

    step("Something that turns the worker on while the site is closed");
    update("check", there);
    mkdirSync(`${dir}/eager`);
    file(
      "eager/docker",
      `#!/bin/bash
export PATH=${JSON.stringify(process.env.PATH)}
docker "$@" || exit
case " $* " in *" --no-start "*) docker start ${project}-worker-1 >&2 ;; esac
`,
    );
    chmodSync(`${dir}/eager/docker`, 0o755);
    const eager = { env: { PATH: `${dir}/eager:${process.env.PATH}` } };
    const early = startUpdate("apply", [...there, apply], eager);
    assert.equal(early.status, 1, early.output);
    assert.match(early.output, /turned the worker on[\s\S]*The site is open again/);
    mustBe("first", true);

    step("Ctrl+C in the middle of a migration, and a second script that comes too early");
    // What a crash of the machine can leave does not count as a script that works.
    docker(["create", "--name", `${project}-update-lock`, helperImage, "true"]);
    const slow = between("first", "slow");
    update("check", [...slow, without]);
    const text = await interruptByHand([...slow, without, apply], () =>
      update("return", [...slow, apply], /update-apply\.mjs is still working/),
    );
    assert.match(text, /The site is open again with the version from before/);
    assert.ok(!text.includes(secret));
    mustBe("first", true);
    assert.equal(names(), "ada,nora");
    assert.equal(asides().length, 2);

    step("A version that changes the files of people");
    computer("bot", appdata, "--label", "rakazo.botId=bot");
    const changing = between("first", "files");
    update("check", changing);
    // The computer of a bot goes on writing, and that is not the update.
    const busy = "while sleep 0.2; do date > /home/bot/file; done";
    docker(["exec", "-d", `${id}-bot`, "bash", "-c", busy]);
    const told = update("apply", [...changing, apply]);
    assert.match(told, /changed 1 files from before[\s\S]*_appdata: \.\/note\n/);
    assert.doesNotMatch(told, /homes\/bot|later/);
    update("open", [...changing, apply], /changed 1 files from before/);
    mustBe("files", false);
    update("open", [...changing, "--accept-changed-files", apply]);
    mustBe("files", true);
    update("return", [...changing, apply]);
    mustBe("first", true);
    assert.equal(inVolume(appdata, "cat artifacts/s1/f1"), "attached");

    const swapping = between("first", "swap");
    update("check", swapping);
    const found = update("apply", [...swapping, apply]);
    assert.match(found, /changed 2 files from before/);
    assert.match(found, /_appdata: \.\/note\n[\s\S]*_appdata: \.\/artifacts\/s1\/f1 \(gone\)\n/);
    update("open", [...swapping, apply], /changed 2 files from before/);
    update("return", [...swapping, apply]);
  },

  // Each part takes one point in three, and together they take every one.
  "apply-1": () => killApply(1),
  "apply-2": () => killApply(2),
  "apply-3": () => killApply(3),

  async "return-opening"() {
    step("An opening killed at every point can be repeated");
    for (let at = 1, more = true; more; at += 1) {
      goForward(there);
      more = await kill("open", there, at);
      if (more) assertSafe();
      if (at % 2 && more) update("open", [...there, apply]);
      if (at % 2) mustBe("second", true);
      update("return", [...there, apply]);
      mustBe("first", true);
      assert.equal(names(), "ada,nora");
    }
  },

  async "return-open"() {
    step("Return after the site opened");
    let written = 0;
    await killReturn(
      there,
      () => {
        goForward(there);
        update("open", [...there, apply]);
        written += 1;
        write(`n${written}`);
      },
      () =>
        assert.equal(
          sql("SELECT count(*) FROM notes WHERE name LIKE 'n_%' AND id > 2"),
          `${written}`,
        ),
    );
  },

  async "return-backup"() {
    step("Return with the backup");
    const gone = between("first", "gone");
    await killReturn(
      gone,
      () => goForward([...gone, without]),
      () => {
        assert.equal(names(), "ada,nora");
        assert.equal(hasColumn("old_choice"), true);
        assert.ok(!databases().includes(`${database}_restore`));
      },
    );
  },
};

function goForward(args) {
  update("check", args);
  update("apply", [...args, apply]);
}

async function killReturn(args, prepare, check) {
  for (let at = 1; ; at += 1) {
    prepare();
    const killed = await kill("return", args, at);
    if (killed) {
      assertSafe();
      // The first change is the note that it began: before it, the way back is as it was.
      update("return", [...args, apply]);
    }
    mustBe("first", true);
    check();
    if (!killed) return;
  }
}

// Interruptions

// Stands in for docker, as in check-cutover-interruptions.mjs: it kills the script that asked for
// a change, before the change or half a second into a long one.
const wrapper = file(
  "docker",
  `#!/bin/bash
export PATH=${JSON.stringify(process.env.PATH)}
long= input=
case " $* " in
  *" --project-name "*" up "*) long=yes ;;
  " run "*"-cutover:/record:ro "*) exec docker "$@" ;;
  " run "*"-cutover:/record "*) ;;
  " exec "*" pg_dump "* | " exec "*" pg_restore "*) long=yes ;;
  " exec "*" createdb "* | " exec "*" dropdb "* | " stop "*) ;;
  " exec -i "*" psql "*)
    input=$(mktemp)
    cat >"$input"
    exec <"$input"
    grep -qE '^ *(CREATE|DROP|ALTER) DATABASE' "$input" || exec docker "$@"
    ;;
  *) exec docker "$@" ;;
esac
count() { echo $(($(cat "$POINTS") + 1)) >"$POINTS"; [ "$(cat "$POINTS")" = "$KILL_AT" ]; }
# The scripts can start one another, and a lost connection ends them all.
end() { kill -9 -- "-$(ps -o pgid= $$ | tr -d ' ')"; }
if count; then
  echo "before: $*" >"$POINTS.killed"
  end
fi
if [ -n "$long" ] && count; then
  echo "during: $*" >"$POINTS.killed"
  docker "$@" <&0 &
  sleep 0.5
  end
fi
exec docker "$@"
`,
);
chmodSync(wrapper, 0o755);

let interrupted = 0;
/** Kills a script at one point. False when it has no such point, and so finished. */
async function kill(script, args, at) {
  const points = file("points", "0");
  rmSync(`${points}.killed`, { force: true });
  const env = { PATH: `${dir}:${process.env.PATH}`, POINTS: points, KILL_AT: String(at) };
  const { signal, code, text } = await inOwnGroup(script, args, env);
  assert.ok(!text.includes(secret), `${script} printed a secret`);
  if (signal !== "SIGKILL") {
    assert.equal(code, 0, `${script}\n${text}`);
    assert.ok(Number(readFileSync(points, "utf8")) < at, `${script} was not killed at ${at}`);
    return false;
  }
  interrupted += 1;
  const what = readFileSync(`${points}.killed`, "utf8").trim().slice(0, 160);
  console.log(`  ${script} killed at ${at}, ${what}`);
  for (let i = 0; running(`name=^${project}-cutover-helper$`); i += 1) {
    assert.ok(i < 120, "the helper container is still running");
    await sleep(500);
  }
  return true;
}

function inOwnGroup(script, args, env, during) {
  const child = spawn(
    process.execPath,
    [`scripts/secondfire/update-${script}.mjs`, ...args, apply],
    {
      ...{ detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } },
    },
  );
  let text = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (part) => {
      text += part;
    });
  during?.(child);
  return new Promise((resolve) =>
    child.on("close", (code, signal) => resolve({ code, signal, text })),
  );
}

async function interruptByHand(args, before) {
  const { code, text } = await inOwnGroup("apply", args, {}, async (child) => {
    while (!running(`name=^${project}-migrate-1$`)) await sleep(200);
    before();
    await sleep(1500);
    process.kill(-child.pid, "SIGINT");
  });
  assert.equal(code, 1, text);
  return text;
}

/** Whatever was killed, people never reach a version that is only halfway there. */
function assertSafe() {
  const { versions, open } = now();
  if (open) assert.ok(versions.length < 2, `open with ${versions.join(" and ")}`);
}

async function killApply(first) {
  step(`An update killed at the points ${first}, ${first + 3}, ${first + 6} and so on`);
  update("check", there);
  for (let at = first; ; at += 3) {
    const killed = await kill("apply", there, at);
    assertSafe();
    // The first change is the note that it began. Killed before it, there is nothing to undo.
    if (!killed || at > 1) {
      if (killed) {
        update("apply", [...there, apply], /did not finish|waiting for its test/);
        update("open", [...there, apply], /No update is waiting|waiting for its test/);
      }
      update("return", [...there, apply]);
    }
    mustBe("first", true);
    assert.equal(names(), "ada,nora");
    onlyOwn();
    if (!killed) return;
    // What was applied stays, so the check of before does not count any more.
    update("check", there);
  }
}

/** Changes only the next environment file, and puts the old bytes back. */
function spoil(envPath) {
  const saved = readFileSync(envPath, "utf8");
  if (!/^ENCRYPTION_KEY=/m.test(saved)) throw new Error("The environment file has no ENCRYPTION_KEY.");
  writeFileSync(envPath, saved.replace(/^ENCRYPTION_KEY=.*$/m, "ENCRYPTION_KEY=changed-after-the-update"));
  return () => writeFileSync(envPath, saved);
}

/** The backup keeps both sides, and nobody else can read either copy. */
function protectedSettings() {
  const folders = readdirSync(backups).filter((name) => name.startsWith("update-")).sort();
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
async function keptSix() {
  const count = () =>
    Number(
      sql(
        "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
      ),
    );
  const deployed = VERSIONS.first.deployed;
  const third = "20270328000000_secondfire_function_permissions";
  const runs = [
    "20270328000000_zero_price_live_speech",
    "20270328000001_validate_zero_price_live_speech",
    "20270329000000_secondfire_home_send",
    "20270330000000_bot_skill_scope",
    "20270330010000_secondfire_result_audience",
  ];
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
    sql(`UPDATE runs SET "routineId" = 'routine-${tag}', "updatedAt" = now() WHERE id = 'run-null-${tag}'`);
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
  const withoutThird = deployed.split(",").filter((name) => name !== third).join(",");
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
  update("apply", [...jump, apply]);
  assert.equal(count(), 582 + runs.length);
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
  assert.equal(
    waitingAfter,
    [...KEPT_WAITING, "20270329000000_drop_billing_entry_service_kind", "20270329000001_secondfire_home_send_guard"]
      .sort()
      .join(","),
  );

  step("A changed setting does not stop the first return while the site is closed");
  const restoreClosed = spoil(next);
  const dry = update("return", jump);
  assert.match(dry, /Warning: a setting changed after the update/);
  assert.match(dry, /Would go back/);
  const fromBackup = update("return", [...jump, "--from-backup"]);
  assert.match(fromBackup, /Warning: a setting changed after the update/);
  assert.match(fromBackup, /Would go back/);
  mustBe("third", false);
  restoreClosed();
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
  assert.equal(sql(`SELECT count(*) FROM "computer_allowance_grants" WHERE id = 'other-grant'`), "0");
  sql(`INSERT INTO vault_credentials(id,"userId",name,origin,auth,ciphertext,"updatedAt")
      VALUES ('v-yes','u','Yes','https://example.invalid','{}','fake',now());
    INSERT INTO pilot_logins(id,space_id,user_id,bot_id,credential_id,saved_at,site,activation,grant_id)
      VALUES ('yes-row','s','u','b','v-yes',now(),'example.invalid','test','yes-row');
    UPDATE pilot_logins SET proof = 'temporary-seal' WHERE id = 'yes-row';
    UPDATE pilot_logins SET grant_id = 'fresh-yes' WHERE id = 'yes-row';`);
  assert.equal(
    sql("SELECT CASE WHEN proof IS NULL THEN 'yes' ELSE 'no' END FROM pilot_logins WHERE grant_id = 'fresh-yes'"),
    "yes",
  );

  step("A changed setting does not stop the first return while the site is open");
  const restoreOpen = spoil(next);
  assert.match(update("return", [...jump, apply]), /Warning: a setting changed after the update/);
  restoreOpen();
  mustBe("first", true);
  assert.equal(record().earlier.phase, "open");
  stillThere();
  assert.equal(picture(), rows);
  exercise("back");
  update("return", [...ab, apply]);
  mustBe("first", true);
  update("return", ab, /no update to go back from/);
  onlyOwn();
}

try {
  const part = parts[process.argv[2]];
  if (!part) throw new Error(`Choose one of: ${Object.keys(parts).join(", ")}`);
  startFirst();
  await part();
  console.log(`Passed. The scripts recovered from ${interrupted} interruptions.`);
} finally {
  cleanUp();
}
