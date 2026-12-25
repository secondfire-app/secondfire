#!/usr/bin/env node
// Rehearses docs/secondfire/install-and-rollback.md with invented data, in the order of the
// guide, together with the mistakes that must not lose anything. The interruptions are in
// check-cutover-interruptions.mjs, and the copy of strange or changing files in
// check-volume-sync.mjs. Needs what rehearsal/small-install.mjs needs.
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { forgetComputers } from "./cutover-lib-database.mjs";
import {
  after,
  afterReopen,
  alias,
  apply,
  backward,
  badImage,
  before,
  beforeReopen,
  checkDoor,
  cleanUp,
  common,
  compose,
  computer,
  createVolume,
  database,
  dir,
  docker,
  dockerName,
  doorAfter,
  doorBefore,
  doorCompose,
  down,
  env,
  envEmptySite,
  envNoSite,
  envText,
  exists,
  expected,
  file,
  files,
  fillPrevious,
  fingerprint,
  forward,
  helperImage,
  id,
  inVolume,
  isOpen,
  key,
  leftover,
  makeBadTar,
  migrate,
  mustRun,
  mustWait,
  names,
  newData,
  newDatabase,
  newDoor,
  next,
  off,
  oldData,
  oldDatabase,
  oldDoor,
  oldDoorState,
  previous,
  projects,
  queueJob,
  record,
  removeVolumes,
  run,
  running,
  saveRecord,
  secret,
  site,
  sql,
  start,
  startPrevious,
  step,
  supervisor,
  without,
} from "./rehearsal/small-install.mjs";

try {
  step("The previous version is running");
  startPrevious();
  const handMade = oldDoorState();
  assert.deepEqual(handMade.networks, ["bridge", `${before}_edge`]);
  fillPrevious();
  computer("bot-stopped", oldData, "--label", "rakazo.botId=stopped");
  docker(["stop", "-t", "0", `${id}-bot-stopped`]);
  inVolume(`${id}-other`, "mkdir -p homes/bot");
  computer("bot-other", `${id}-other`, "--label", "rakazo.botId=other");

  step("Every script says which Docker it reaches, and stops on another one");
  for (const [script, args] of [
    ["stop", forward],
    ["copy-ahead", forward],
    ["copy-volumes", forward],
    ["switch", forward],
    ["open", forward],
    ["rollback", beforeReopen],
    ["rollback", afterReopen],
  ]) {
    const unnamed = without(args, "--expect-docker", dockerName);
    run(script, [...unnamed, apply], /Docker host: \S+ .*\n.*Pass --expect-docker/);
    run(script, [...args, "--expect-docker", "elsewhere", apply], /not of "elsewhere"/);
  }
  run("preflight", [...forward, "--expect-docker", "elsewhere"], /not of "elsewhere"/);
  assert.equal(isOpen(), true);

  step("Step 5: preflight");
  const plan = run("preflight", forward);
  assert.match(plan, /Bot computers to remove, files kept: 2/);
  assert.match(plan, /will run: .*api.*\nServices that stay off: model\n/);
  assert.match(plan, new RegExp(`Networks to free .*: ${before}_edge\n`));
  assert.match(plan, new RegExp(`Front door to set aside, not removed: ${id}-door\n`));
  run("preflight", [...common, "-f", next, "-f", alias, ...off], /not with the files.*supervisor/);
  run("preflight", without(forward, ...off), /off today: model. Pass --keep-off/);
  assert.match(run("preflight", [...without(forward, ...off), "--new-service", "model"]), /passed/);
  run("preflight", [...forward, "--keep-off", "api"], /run today, so they cannot stay off: api/);
  run("preflight", [...forward, "--keep-off", "migrate"], /cannot stay off, others need.*migrate/);
  run("preflight", without(forward, ...oldDoor), /Pass --previous-door/);
  run(
    "preflight",
    [...common, "-f", next, "-f", supervisor, ...newDoor, ...oldDoor, ...off],
    /sends visitors to "stack-caddy", but no service/,
  );
  run(
    "preflight",
    [...without(forward, ...newDoor), "--front-door-file", doorBefore],
    /does not join the network \S+-new_edge/,
  );
  renameSync(key, `${key}.away`);
  run("preflight", forward, /Missing on this host.*key\.json/);
  assert.equal(existsSync(key), false);
  renameSync(`${key}.away`, key);
  const twice = file("twice", `${envText}\nRAKAZO_IMAGE_TAG=other\nSECONDFIRE_SITE_DIR=${site}\n`);
  run("preflight", [...forward, "--env-file", twice], /Written twice .*: RAKAZO_IMAGE_TAG\./);
  const needed = () => Number(/([\d.]+) GB needed/.exec(run("preflight", forward))[1]);
  const small = needed();
  inVolume(oldData, "fallocate -l 3G large");
  assert.ok(needed() - small > 2.9, "the space for files over 2 GiB is not counted");
  inVolume(oldData, "rm large");
  const guest = (network) =>
    docker([
      ...["run", "-d", "--init", "--name", `${id}-guest`, "--network", network],
      ...[helperImage, "sleep", "infinity"],
    ]);
  guest(`${before}_edge`);
  run("preflight", forward, /holds the addresses .*Containers that stay on it: \S+-guest/);
  run("stop", [...forward, apply], /Containers that stay on it: \S+-guest/);
  assert.equal(isOpen(), true);
  docker(["stop", "-t", "0", `${id}-guest`]);
  run("stop", [...forward, apply], /Containers that stay on it: \S+-guest/);
  docker(["rm", "-f", `${id}-guest`]);

  step("The container of something else on this host is never taken for the front door");
  const stranger = [...without(forward, ...oldDoor), "--previous-door", `${id}-bot-other`];
  run("preflight", stranger, /is on no network of "\S+-old", so it is not its front door/);
  run("stop", [...stranger, apply], /so it is not its front door/);
  assert.ok(running(`name=${id}-bot-other`));
  run("preflight", [...forward, "--helper-image", `${id}:none`], /docker pull/);
  run("preflight", [...forward, "--min-free-gb", "999999"], /Not enough free space/);
  for (const file of [envNoSite, envEmptySite])
    run("preflight", [...forward, "--env-file", file], /front door needs .* missing or empty/);
  const broken = file("broken", `${envText}\nBROKEN="${secret}\n`);
  run("preflight", [...forward, "--env-file", broken], /see line \d+/);
  run("copy-volumes", [...forward, apply], /still has running containers/);

  step("Every step uses the database of api and worker, not the one the container names");
  const owner = (args) => [...args, "--of", "previous"];
  const address = (name, user = "rakazo_app") =>
    `postgres://${user}:${secret}@postgres:5432/${name}`;
  const writes = (name, ...services) =>
    file(
      `writes-${name}-${services.join("-")}.yml`,
      `services:\n${services
        .map(
          (service) => `  ${service}:\n    environment:\n      DATABASE_URL: ${address(name)}
${service === "migrate" ? `      DATABASE_MIGRATION_URL: ${address(name, "postgres")}\n` : ""}`,
        )
        .join("")}`,
    );
  assert.match(plan, new RegExp(`today and with the new files: ${database}\n`));
  assert.match(
    run("database", owner(backward)),
    new RegExp(
      `another database name, "${leftover}".*\nDB_OWNER=postgres\nDB_NAME=${database}\nTime: .*\n$`,
    ),
  );
  const envOld = file(
    "env-old-name",
    readFileSync(env, "utf8").replace(`=${database}\n`, `=${leftover}\n`),
  );
  const envOldArgs = ["--env-file", envOld];
  const elsewhere = new RegExp(`use the database "${database}", but .* would use "${leftover}"`);
  run("preflight", [...forward, ...envOldArgs], elsewhere);
  run("database", owner([...backward, ...envOldArgs]), elsewhere);
  run("stop", [...forward, ...envOldArgs, apply], elsewhere);
  run("rollback", [...beforeReopen, ...envOldArgs, apply], elsewhere);
  // A Compose file of the host may write the address instead: then it must do so for migrate too.
  const all = writes(database, "migrate", "api", "worker");
  assert.match(run("preflight", [...forward, ...envOldArgs, "-f", all]), /checks passed/);
  run(
    "preflight",
    [...forward, ...envOldArgs, "-f", writes(database, "api", "worker")],
    new RegExp(`Different databases .*${leftover} in DATABASE_URL of migrate`),
  );
  const strange = file(
    "strange.yml",
    `services: { api: { environment: { DATABASE_URL: "${address(database)}?host=elsewhere" } } }`,
  );
  run("preflight", [...forward, "-f", strange], /not as expected in .*: DATABASE_URL of api\./);
  const restartWorker = (...extra) =>
    docker([
      ...["compose", "-p", before, "--env-file", env, ...files(previous), ...extra],
      ...["up", "-d", "--no-deps", "--wait", "worker"],
    ]);
  restartWorker("-f", writes(leftover, "worker"));
  const disagree = new RegExp(
    `Different databases in the containers .*${leftover} in DATABASE_URL`,
  );
  run("preflight", forward, disagree);
  run("database", owner(backward), disagree);
  run("stop", [...forward, apply], disagree);
  restartWorker();
  assert.equal(isOpen(), true);

  step("A backup passes only when it holds the database in use");
  const inPostgres = (script) =>
    compose(before, previous, "exec", "-T", "postgres", "bash", "-euc", script);
  const dump = (name) => {
    inPostgres(`pg_dump -U postgres -d ${name} -Fc > /tmp/${name}.dump`);
    const to = path.join(dir, `${name}.dump`);
    docker(["cp", `${before}-postgres-1:/tmp/${name}.dump`, to]);
    return ["--backup", to];
  };
  const backups = { right: dump(database), wrong: dump(leftover) };
  const checkBackup = (backup, refusal) =>
    run("check-backup", [...owner(backward), ...backup], refusal);
  checkBackup(backups.right, /Still running: .*api.*Close the site first/);
  compose(before, previous, "stop", "-t", "0", "api", "worker");
  assert.match(
    checkBackup(backups.right),
    new RegExp(`database in use, "${database}": 6 tables, 9 rows`),
  );
  checkBackup(backups.wrong, /not a backup of the database in use.*public\.computers 2\/0/);
  assert.equal(
    sql(before, "SELECT count(*) FROM pg_database WHERE datname = 'restore_trial'"),
    "0",
  );
  compose(before, previous, "start", "api", "worker");

  step("Attached files that are missing or in an external store are found with the site open");
  assert.match(plan, /Attached files in the volume: 1\.\n/);
  assert.doesNotMatch(plan, /external object store/);
  const lostFiles = /knows 1 attached files .* folder "artifacts" is missing/;
  const saved = path.join(dir, "saved");
  mkdirSync(saved, { mode: 0o755 });
  const saveFiles = (refusal, ...extra) =>
    run("save-files", [...owner(backward), "--backup", saved, ...extra], refusal);
  const external = "INSERT INTO artifacts VALUES ('s1', 'object:invented')";
  const local = `DELETE FROM artifacts WHERE "storageKey" = 'object:invented'`;
  inVolume(oldData, "mv artifacts away");
  run("preflight", forward, lostFiles);
  inVolume(oldData, "mv away artifacts");
  const bucket = file(
    "bucket.yml",
    "services: { api: { environment: { OBJECT_STORAGE_BUCKET: invented } } }",
  );
  run("preflight", [...forward, "-f", bucket], /do not all use the same store/);
  run("database", [...owner(backward), "-f", bucket], /do not all use the same store/);
  sql(before, external);
  assert.match(run("preflight", forward), /external object store: 1\. No script here saves them/);
  saveFiles(/Still running: .*api/);
  compose(before, previous, "stop", "-t", "0", "api", "worker");
  saveFiles(/Save that store, then repeat .* --external-store-saved/);
  assert.deepEqual(readdirSync(saved), []);
  const partial = saveFiles(undefined, "--external-store-saved");
  assert.match(partial, /1 files\. The attached files in the external object store are not in it/);
  assert.doesNotMatch(partial, /identical/);
  sql(before, local);
  assert.match(saveFiles(), /The copy of the attached files is identical: 1 files\./);
  assert.deepEqual(
    readdirSync(saved).map((name) => [name, statSync(path.join(saved, name)).mode & 0o777]),
    ["before-artifacts.sha256", "before-artifacts.tar"].map((name) => [name, 0o600]),
  );
  inVolume(oldData, "mv artifacts away");
  saveFiles(lostFiles);
  sql(before, "CREATE TABLE kept AS TABLE artifacts; DELETE FROM artifacts");
  sql(before, "CREATE TABLE kept_images AS TABLE page_images; DELETE FROM page_images");
  const nothing = saveFiles();
  assert.match(nothing, /nothing to copy/);
  assert.doesNotMatch(nothing, /identical/);
  sql(before, "INSERT INTO artifacts TABLE kept; INSERT INTO page_images TABLE kept_images");
  sql(before, "DROP TABLE kept, kept_images");
  inVolume(oldData, "mv away artifacts");
  compose(before, previous, "start", "api", "worker");

  step("A copy ahead, with the site open, is never a finished copy");
  const volumes = () => docker(["volume", "ls", "-q"]).split("\n").sort();
  const untouched = volumes();
  const counted = run("copy-ahead", forward);
  assert.match(counted, /\S+-old_appdata: \d+ files, 3\.1\d? MB; \d+ to copy, 0 to compare/);
  assert.match(
    counted,
    /\S+-old_postgres: .* a database, always copied whole with the site closed/,
  );
  assert.match(counted, /Estimated time with the site closed, for the files only: \d/);
  assert.match(counted, /Nothing was changed[\s\S]*Time: \d/);
  assert.deepEqual(volumes(), untouched);
  assert.match(plan, /Note: there is no finished copy ahead/);
  assert.match(run("copy-ahead", [...forward, apply]), /It is not a finished copy/);
  assert.equal(isOpen(), true);
  assert.ok(exists(`${id}-bot`));
  assert.equal(record(), undefined);
  assert.equal(inVolume(newDatabase, "find . -mindepth 1"), "");
  assert.equal(inVolume(newData, "cat homes/bot/*"), "hello");
  assert.match(run("preflight", forward), /Last copy ahead: 2/);
  run("copy-ahead", [...forward, "--rest", "often", apply], /--rest needs a number/);
  run("copy-ahead", [...forward, "--min-free-gb", "999999", apply], /Not enough free space/);
  for (const script of ["switch", "open"])
    run(script, [...forward, apply], /There is no finished copy/);
  run("rollback", [...afterReopen, apply], /never opened/);
  // Nobody can start PostgreSQL there and find it taken for a copy.
  inVolume(newDatabase, "echo unknown > file");
  run(
    "copy-ahead",
    [...forward, apply],
    /already hold data that no cutover put there: \S+_postgres/,
  );
  removeVolumes(newData, newDatabase, `${after}-cutover`);

  step("A change of mind before step 11: closed, then open again with the same front door");
  const started = (service) =>
    docker(["inspect", "-f", "{{.State.StartedAt}}", `${before}-${service}-1`]);
  const postgresId = () => docker(["inspect", "-f", "{{.Id}}", `${before}-postgres-1`]);
  const firstPostgres = postgresId();
  run("rollback", [...beforeReopen, apply]);
  // Its settings changed, so Compose makes PostgreSQL again: only with api and worker stopped.
  assert.notEqual(postgresId(), firstPostgres);
  assert.ok(started("api") > started("postgres"));
  assert.equal(running(`name=^${before}-worker-1$`), "");
  assert.equal(names(before, "before"), "ada,nora");
  assert.equal(isOpen(), false);
  assert.deepEqual(oldDoorState(), handMade);
  run("open", [...without(backward, ...oldDoor), apply], /Pass --previous-door \S+-door\./);
  docker(["network", "disconnect", `${before}_edge`, `${id}-door`]);
  run("open", [...backward, apply], /not back in its place. Repeat cutover-rollback/);
  assert.equal(isOpen(), false);
  run("rollback", [...beforeReopen, apply]);
  assert.deepEqual(oldDoorState(), handMade);
  run("open", [...backward, apply]);
  assert.equal(isOpen(), true);
  assert.ok(!running(`label=com.docker.compose.project=${before}`).includes("model"));

  mkdirSync(path.join(dir, "late"));
  // Stands in for docker. Just before the project stops somebody turns on a computer, and
  // Docker finishes making another while the first ones are removed.
  const lateDocker = file(
    "late/docker",
    `#!/bin/bash
export PATH=${JSON.stringify(process.env.PATH)}
turn_on() {
  [ ! -e "$LATE.$1" ] || return 0
  : >"$LATE.$1"
  docker run -d --init --name "$LATE_NAME-$1" --label "rakazo.botId=$1" \\
    --mount "type=volume,src=$LATE_VOLUME,dst=/home/bot,volume-subpath=homes/bot" \\
    ${helperImage} sleep infinity >/dev/null
}
case " $* " in
  *" --project-name \${LATE_VOLUME%_appdata} "*" stop "* | *" --project-name \${LATE_VOLUME%_appdata} "*" down "*) turn_on stop ;;
  " rm -f "*) turn_on rm ;;
esac
exec docker "$@"
`,
  );
  chmodSync(lateDocker, 0o755);
  const runWithLateComputers = (script, args, volume) => {
    const seen = path.join(dir, `late-${script}`);
    const { status, output } = start(script, args, {
      env: {
        PATH: `${path.dirname(lateDocker)}:${process.env.PATH}`,
        ...{ LATE: seen, LATE_NAME: `${id}-late-${script}`, LATE_VOLUME: volume },
      },
    });
    assert.equal(status, 0, output);
    for (const when of ["stop", "rm"]) {
      assert.ok(existsSync(`${seen}.${when}`), `no computer was turned on at ${when}`);
      assert.ok(!exists(`${id}-late-${script}-${when}`), `the computer of ${when} is still there`);
    }
  };

  step("Step 11: the previous project stops, and its front door is set aside");
  assert.match(run("stop", forward), /Nothing was changed/);
  assert.equal(isOpen(), true);
  runWithLateComputers("stop", [...forward, apply], oldData);
  const aside = oldDoorState(`${id}-door-before-${after}`);
  assert.deepEqual(aside, { id: handMade.id, networks: ["bridge"] });
  assert.ok(!exists(`${id}-door`) && !docker(["network", "ls"]).includes(`${before}_edge`));
  assert.ok(!exists(`${id}-bot`) && !exists(`${id}-bot-stopped`) && exists(`${id}-bot-other`));
  run("stop", [...forward, apply]);
  assert.deepEqual(
    record().door.networks.map(({ name }) => name),
    [`${before}_edge`],
  );
  run("switch", [...forward, apply], /no finished copy/);
  computer("bot", oldData, "--label", "rakazo.botId=bot");
  run("copy-volumes", [...forward, apply], /Bot computers still use .*-bot\. Run cutover-stop/);
  docker(["rm", "-f", `${id}-bot`]);
  computer("stranger", oldData);
  run("copy-volumes", [...forward, apply], /stranger is running and uses/);
  docker(["rm", "-f", `${id}-stranger`]);
  createVolume(before, "extra");
  run("copy-volumes", forward, /not in the Compose files you passed: \S+_extra/);
  removeVolumes(`${before}_extra`);
  inVolume(`${before}_by_hand`, "echo kept > file");

  step("Mistakes with empty new volumes leave the previous ones alone");
  for (const key of ["postgres", "appdata"]) createVolume(after, key);
  const swapped = [...projects(after, before), "--env-file", env, ...files(next), ...off];
  run("copy-volumes", [...swapped, apply], /Run cutover-stop/);
  run("rollback", [...afterReopen, apply], /never opened/);
  run("stop", [...swapped, apply], /names swapped/);
  inVolume(newData, "echo unknown > file");
  run("copy-volumes", [...forward, apply], /already hold data that no cutover put there/);
  removeVolumes(newData);

  step("A rollback before any copy does not explain unknown data");
  run(
    "rollback",
    without(beforeReopen, ...off).concat(apply),
    /were off before the cutover: model/,
  );
  run("rollback", [...beforeReopen, apply]);
  assert.deepEqual(oldDoorState(), handMade);
  assert.equal(isOpen(), false);
  run("copy-volumes", [...forward, apply], /still has running containers/);
  run("stop", [...forward, apply]);
  inVolume(newData, "echo unknown > file");
  run("copy-volumes", [...forward, apply], /already hold data that no cutover put there/);
  assert.equal(inVolume(newData, "cat file"), "unknown");
  removeVolumes(newData);

  const originalDatabase = fingerprint(oldDatabase);

  step("Without --apply nothing changes");
  assert.match(run("copy-volumes", forward), /Would copy/);
  assert.ok(!docker(["volume", "ls", "-q"]).includes(newData));

  step("Step 12: a full disk interrupts the copy");
  const tiny = ["-o", "type=tmpfs", "-o", "device=tmpfs", "-o", "o=size=1m"];
  createVolume(after, "appdata", ...tiny);
  run(
    ...["copy-volumes", [...forward, apply]],
    /No space left[\s\S]*did not finish.*repeat cutover-copy-volumes\.mjs --apply/,
  );
  const originalData = fingerprint(oldData);
  const intact = () => {
    assert.equal(fingerprint(oldDatabase), originalDatabase);
    assert.equal(fingerprint(oldData), originalData);
  };
  run("switch", [...forward, apply], /did not finish/);
  run("rollback", [...afterReopen, apply], /never opened/);
  run("rollback", ["--mode", "before-reopen", ...swapped, apply], /names swapped/);
  removeVolumes(newData);

  step("A helper left behind by a killed script blocks a second copy");
  docker(["run", "-d", "--name", `${after}-cutover-helper`, helperImage, "sleep", "infinity"]);
  run("copy-volumes", [...forward, apply], /earlier helper is still running/);
  docker(["rm", "-f", `${after}-cutover-helper`]);

  step("A copy that is not identical is refused, and the source cannot be written");
  makeBadTar();
  run("copy-volumes", [...forward, "--helper-image", badImage, apply], /is not identical/);
  intact();
  run("switch", [...forward, apply], /did not finish/);

  step("Step 12: the copy succeeds");
  run("copy-volumes", [...forward, apply]);
  intact();
  assert.equal(fingerprint(newData), originalData);
  assert.match(
    docker(["volume", "inspect", "-f", "{{json .Labels}}", newData]),
    new RegExp(`"com.docker.compose.project":"${after}","com.docker.compose.volume":"appdata"`),
  );
  run("open", [...forward, apply], /Run cutover-switch.mjs/);

  step("The record is void when a volume is replaced or the previous one changes");
  removeVolumes(newData);
  createVolume(after, "appdata");
  run("switch", [...forward, apply], /not the one that was copied/);
  run("copy-volumes", [...forward, apply]);
  inVolume(oldData, "echo late > late");
  run("switch", [...forward, apply], /changed after the copy/);
  run("copy-volumes", [...forward, apply]);

  step("A record that does not list every volume is refused");
  const complete = record();
  for (const volumes of [[], complete.volumes.slice(0, 1), complete.volumes.slice(1), undefined]) {
    saveRecord({ ...complete, volumes });
    run("switch", [...forward, apply], /record of the copy is incomplete/);
  }
  saveRecord(complete);

  step("A cutover that started from another project is refused");
  const other = `${id}-third`;
  createVolume(other, "postgres");
  docker([
    ...["run", "--rm", "-v", `${oldDatabase}:/from:ro`, "-v", `${other}_postgres:/to`],
    ...[helperImage, "cp", "-a", "/from/.", "/to"],
  ]);
  const wrong = (args) => args.map((arg) => (arg === before ? other : arg));
  run("copy-volumes", [...wrong(forward), apply], /started from "\S+-old", not from "\S+-third"/);
  run("switch", [...wrong(forward), apply], /started from/);
  run("rollback", [...wrong(beforeReopen), apply], /started from/);
  assert.deepEqual(record(), complete);
  assert.equal(running(`label=com.docker.compose.project=${other}`), "");
  removeVolumes(`${other}_postgres`);

  step("Steps 13 to 15: migrate, then start closed");
  migrate();
  sql(after, `UPDATE computers SET state = 'running', "providerRef" = 'c1' WHERE id = 'stopped'`);
  // A role that row security applies to must stop the script, not leave the computers as they are.
  sql(after, "CREATE ROLE plain LOGIN");
  sql(after, "CREATE DATABASE plain OWNER plain");
  const plain = (script) =>
    compose(...[after, next, "exec", "-T", "postgres", "bash", "-euo", "pipefail", "-c", script]);
  plain(`pg_dump -U postgres --no-owner -t computers -t secondfire_pilot_burned_starts -t _prisma_migrations ${database} |
    psql -Xq -v ON_ERROR_STOP=1 -U plain plain
    psql -Xq -v ON_ERROR_STOP=1 -U plain plain -c "ALTER TABLE secondfire_pilot_burned_starts
      ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY"`);
  const newPostgres = `${after}-postgres-1`;
  assert.throws(
    () => forgetComputers({ postgres: newPostgres, owner: "plain", name: "plain" }),
    /affected by row-level security/,
  );
  // A missing table is an error, unless the version is older than the migration that makes it.
  const forget = (name) => () =>
    forgetComputers({ postgres: newPostgres, owner: "postgres", name });
  assert.throws(forget("postgres"), /"postgres" did not .* holds no computers of the app/);
  plain(
    "psql -Xq -v ON_ERROR_STOP=1 -U plain plain -c 'DROP TABLE secondfire_pilot_burned_starts'",
  );
  assert.throws(forget("plain"), /burned_starts is missing, but its migration ran/);
  plain("psql -Xq -v ON_ERROR_STOP=1 -U plain plain -c 'DELETE FROM _prisma_migrations'");
  assert.doesNotThrow(forget("plain"));
  sql(after, "DROP DATABASE plain");
  sql(after, "DROP ROLE plain");
  run("switch", [...forward, "--env-file", envEmptySite, apply], /missing or empty/);
  run("switch", [...forward, ...envOldArgs, apply], elsewhere);
  assert.equal(exists(`${id}-door`), false);
  queueJob("routine");
  run("switch", [...forward, apply]);
  await mustWait("routine");
  checkDoor();
  assert.equal(isOpen(), false);
  assert.equal(names(after, "after"), "ada,nora");
  assert.equal(expected(after), "other running c2,stopped stopped none");
  const services = running(`label=com.docker.compose.project=${after}`);
  assert.ok(services.includes("supervisor") && !services.includes("tunnel"), services);
  assert.ok(!services.includes("model"), services);

  step("Rollback before reopening");
  run("rollback", [...afterReopen, apply], /never opened/);
  assert.match(run("rollback", beforeReopen), /Nothing was changed/);
  guest(`${after}_edge`);
  run("rollback", [...beforeReopen, apply], /Containers that stay on it: \S+-guest/);
  assert.ok(running(`name=${after}`));
  docker(["rm", "-f", `${id}-guest`]);
  run("rollback", [...beforeReopen, apply]);
  assert.equal(isOpen(), false);
  assert.deepEqual(oldDoorState(), handMade);
  assert.equal(names(before, "before"), "ada,nora");
  assert.equal(expected(before), "other running c2,stopped stopped none");
  assert.ok(!running(`label=com.docker.compose.project=${before}`).includes("model"));
  await mustWait("routine");
  run("open", [...backward, apply]);
  assert.equal(isOpen(), true);
  await mustRun("routine");
  assert.deepEqual(oldDoorState(), handMade);
  sql(before, "INSERT INTO before_notes (name) VALUES ('ivo')");

  step("Before the second attempt, the copy ahead sets the migrated database aside");
  const firstAttempt = fingerprint(newDatabase);
  const taken = `${after}-aside-postgres-20000101000000`;
  inVolume(taken, "echo mine > file");
  const clock = "Date.prototype.toISOString = () => '2000-01-01T00:00:00.000Z'";
  run(
    ...["copy-ahead", [...forward, apply], /already exists and was left alone/],
    ...["--import", `data:text/javascript,${encodeURIComponent(clock)}`],
  );
  assert.equal(inVolume(taken, "cat file"), "mine");
  assert.equal(fingerprint(newDatabase), firstAttempt);
  inVolume(newData, "echo tests > written-by-the-tests");
  run("copy-ahead", [...forward, apply]);
  assert.equal(isOpen(), true);
  assert.equal(record().phase, "reopened");
  assert.equal(inVolume(newDatabase, "find . -mindepth 1"), "");
  const setAside = record().setAside.map(({ volume }) => [volume, fingerprint(volume)]);
  // The copies that were repeated above, after a finished one, set theirs aside too.
  assert.equal(setAside.at(-1)[1], firstAttempt);
  // The site is open: a bot computer goes on after the copy ahead.
  inVolume(oldData, "echo later > homes/bot/later; rm run");

  step("After it, the old copy cannot go live and nothing is copied back");
  run("switch", [...forward, apply], /started again after the copy/);
  run("stop", [...forward, apply]);
  const written = fingerprint(oldDatabase);
  run("switch", [...forward, apply], /no finished copy/);
  run("rollback", [...afterReopen, apply], /never opened/);
  assert.equal(fingerprint(oldDatabase), written);

  step("Second attempt: only the differences are left, then the site opens");
  const last = run("copy-volumes", [...forward, apply]);
  assert.match(
    last,
    /-new_appdata\.\.\.\nIdentical: .*\n {2}Copied 1, compared 0 more, removed 1,/,
  );
  const lastData = fingerprint(oldData);
  assert.equal(fingerprint(newData), lastData);
  assert.equal(fingerprint(newDatabase), fingerprint(oldDatabase));
  assert.equal(record().setAside.length, setAside.length);
  migrate();
  run("switch", [...forward, apply]);
  for (const file of [envNoSite, envEmptySite])
    run("open", [...forward, "--env-file", file, apply], /missing or empty/);
  run("open", [...backward, apply], /another version than the one that was started closed/);
  run("open", [...forward, ...envOldArgs, apply], elsewhere);
  const api = docker(["ps", "-q", "--filter", `name=${after}-api`]);
  docker(["stop", "-t", "0", api]);
  run("open", [...forward, apply], /Not running any more: api\. Run cutover-switch/);
  docker(["start", api]);
  assert.equal(isOpen(), false);
  assert.equal(record().opened, false);
  queueJob("note");
  await mustWait("note");
  run("open", [...forward, apply]);
  assert.equal(isOpen(), true);
  await mustRun("note");
  checkDoor();
  assert.ok(running(`label=com.docker.compose.project=${after}`).includes("tunnel"));
  sql(after, "INSERT INTO after_notes (name) VALUES ('elena')");
  inVolume(newData, "echo new > after-reopen");
  computer("bot-new", newData, "--label", "rakazo.botId=bot");

  step("After reopening, nothing can hide what people wrote");
  run("switch", [...forward, apply], /already opened/);
  run("stop", [...forward, apply], /already opened/);
  run("rollback", [...beforeReopen, apply], /would lose what people wrote/);
  doorCompose(doorAfter, "down");
  down(after);
  run("copy-volumes", [...forward, apply], /already opened/);

  step("Rollback after reopening: reverse the database, start the previous version");
  compose(after, next, "up", "-d", "--wait", "postgres");
  sql(after, "ALTER TABLE after_notes RENAME TO before_notes");
  for (const files of [backward, forward])
    run("open", [...files, apply], /[Rr]un cutover-rollback\.mjs --mode after-reopen/);
  assert.equal(isOpen(), false);
  run("rollback", [...afterReopen, ...envOldArgs, apply], elsewhere);
  queueJob("late-note");
  runWithLateComputers("rollback", [...afterReopen, apply], newData);
  assert.ok(!exists(`${id}-bot-new`) && exists(`${id}-bot-other`));
  assert.equal(isOpen(), false);
  await mustWait("late-note");
  assert.equal(names(after, "before"), "ada,nora,ivo,elena");
  assert.equal(inVolume(newData, "cat after-reopen"), "new");
  run("open", [...backward, apply]);
  assert.equal(isOpen(), true);

  step("Forward again: an ordinary update on the same volumes");
  doorCompose(doorAfter, "stop");
  down(after);
  migrate();
  run("rollback", ["--mode", "after-reopen", ...forward, apply]);
  assert.equal(isOpen(), false);
  run("open", [...forward, apply]);
  assert.equal(isOpen(), true);
  checkDoor();
  assert.equal(names(after, "after"), "ada,nora,ivo,elena");
  assert.equal(running(`label=com.docker.compose.project=${before}`), "");

  step("Every earlier copy is still there");
  assert.equal(fingerprint(oldDatabase), written);
  assert.equal(fingerprint(oldData), lastData);
  assert.equal(inVolume(`${before}_by_hand`, "cat file"), "kept");
  for (const [volume, digest] of setAside) assert.equal(fingerprint(volume), digest);
  assert.deepEqual(oldDoorState(`${id}-door-before-${after}`), aside);

  step("Once the owner removes the previous volumes, the ways of the new project still work");
  removeVolumes(oldDatabase, oldData);
  assert.match(run("rollback", afterReopen), /Nothing was changed/);
  saveRecord({ ...record(), volumes: [] });
  run("rollback", [...afterReopen, apply], /it lists no volume/);
  console.log("The whole cutover rehearsal passed.");
} finally {
  cleanUp();
}
