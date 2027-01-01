#!/usr/bin/env node
// Updates an invented install and brings it back, in every way that can go wrong. Needs what
// rehearsal/small-install.mjs needs, on Linux.
//
//   node scripts/secondfire/check-update.mjs <part>, where the parts are the names in "parts"
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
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
import { parseUpdate, readUpdate } from "./update-lib.mjs";

const without = "--accept-no-return";
const there = between("first", "second");
const write = (name) => sql(`INSERT INTO notes (name) VALUES ('${name}')`);
/** Nothing that the scripts make for themselves may stay. */
const onlyOwn = () => assert.deepEqual(databases(), [database, "postgres"]);
const asides = () => databases().filter((name) => name.startsWith(`${database}_aside_`));

const parts = {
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

try {
  const part = parts[process.argv[2]];
  if (!part) throw new Error(`Choose one of: ${Object.keys(parts).join(", ")}`);
  startFirst();
  await part();
  console.log(`Passed. The scripts recovered from ${interrupted} interruptions.`);
} finally {
  cleanUp();
}
