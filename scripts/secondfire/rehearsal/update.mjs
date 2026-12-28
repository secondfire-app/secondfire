#!/usr/bin/env node
// Rehearses docs/secondfire/update-and-return.md with the real images of two versions, on an
// invented install as large as a real one: about 424,000 files, 9.5 GB, and a database of 1.5 GB.
// It runs the commands of the guide as they are written there, and measures from outside how long
// the site does not answer. Only for a disposable machine: it uses the real names and ports.
//
//   node scripts/secondfire/rehearsal/update.mjs <saving|migrating|starting>
//
// The word is where the last update is killed. Needs EXPECT_DOCKER, OLD_CHECKOUT, OLD_TAG, NEW_TAG,
// IMAGE and REHEARSAL_DIR, and the images.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { differences, docker, snapshot, sql, wait } from "./client.mjs";
import { check, checkClosed, checkComputers, seed, write } from "./data.mjs";
import {
  assignments,
  checkout,
  containerOf,
  logs,
  minutes,
  portOf,
  Rehearsal,
  requireOwnMachine,
  services,
  setting,
} from "./guide.mjs";
import { DOOR_PORT, STACK_PORT, writeHost } from "./previous-install.mjs";

const PROJECT = "secondfire";
const KILLS = {
  saving: /^- Close the site and wait/m,
  migrating: /^- Restore the backup on trial/m,
  starting: /^- Migrate/m,
};
const point = process.argv[2];
const scale = Number(process.env.SCALE ?? 1);
const dockerName = requireOwnMachine(PROJECT);
const dir = setting("REHEARSAL_DIR");
const old = setting("OLD_CHECKOUT");
const [from, to, image] = ["OLD_TAG", "NEW_TAG", "IMAGE"].map(setting);
const rehearsal = new Rehearsal("docs/secondfire/update-and-return.md", dir);
const stage = rehearsal.stage.bind(rehearsal);
const rows = [];
let values;
let data;
let expected;
let watcher;

const guide = (name, options) => rehearsal.run(name, values, options);
const need = (output, text) => {
  if (!text.test(output)) throw new Error(`The guide did not say ${text}`);
};

function writeFiles() {
  // The files of a host after the move: its last names, on the images of the version in use.
  const host = writeHost({
    ...{ dir, checkout: old, tools: checkout, previousCheckout: old, image, dockerName },
    tags: { previous: from, next: from },
  });
  copyFileSync(host.NEW_ENV, `${dir}/next.env`);
  const text = readFileSync(`${dir}/next.env`, "utf8");
  writeFileSync(`${dir}/next.env`, text.replaceAll(`=${from}\n`, `=${to}\n`));
  mkdirSync(`${dir}/backups`, { mode: 0o700 });
  return {
    ...{ DOCKER_NAME: dockerName, NEW: checkout, OLD: old, HOST: host.NEW_HOST },
    ...{ NEW_ENV: `${dir}/next.env`, OLD_ENV: host.NEW_ENV, BACKUPS: `${dir}/backups` },
  };
}

/** The version in use, started as on the host. */
function startInUse() {
  const script = `set -euo pipefail\n${assignments(values)}${rehearsal.blocks.get("shell")}
old() { docker compose -p ${PROJECT} --env-file "$OLD_ENV" "\${OLD_FILES[@]}" "$@"; }
old up -d --no-build --pull never --wait supervisor api worker web caddy
docker compose -p secondfire-app --env-file "$OLD_ENV" -f "$OLD/infra/secondfire-app/docker-compose.yml" up -d --wait
# One service of the model was stopped by a person, the other was never started.
old up -d --no-build --pull never --no-deps model-api
old stop -t 1 model-api`;
  const { status } = spawnSync("bash", ["-c", script], { stdio: "inherit" });
  if (status !== 0) throw new Error("The version in use did not start");
}

function install(open) {
  const ports = open
    ? { door: DOOR_PORT, stack: STACK_PORT }
    : { door: portOf("secondfire-app", 8080), stack: portOf(containerOf(PROJECT, "caddy"), 5173) };
  return { project: PROJECT, api: "/api/secondfire", tables: "secondfire", ...ports };
}

/** Everything that people see, on the version that runs, with every service of before. */
const verify = (text, tag, { open }) =>
  stage(text, async () => {
    const running = services(PROJECT);
    // Closed, no job may run, so everything but the worker.
    const wanted = open ? expected : expected.filter((name) => name !== "worker");
    if (running.join() !== wanted.join())
      throw new Error(`Running: ${running.join(", ")}. Expected: ${wanted.join(", ")}`);
    const used = docker(["inspect", "-f", "{{.Config.Image}}", containerOf(PROJECT, "api")]);
    if (used !== `${image}:${tag}`) throw new Error(`The api runs ${used}`);
    if (!open) await checkClosed();
    await check(install(open), data);
    await checkComputers(install(open), data);
  });

// Data as large as on a server

const inFiles = (args, input) =>
  docker(
    [
      ...["run", "--rm", "-i", "--network", "none", "-v", `${PROJECT}_appdata:/v`, "-w", "/v"],
      ...["debian:trixie-slim", ...args],
    ],
    { input },
  );

function fillFiles() {
  const fill = readFileSync(new URL("./fill-volume.pl", import.meta.url), "utf8");
  inFiles(["perl", "-", "fill", String(scale)], fill);
  inFiles(["chown", "-hR", "1000:1000", "web", "homes"]);
}

/** Rows of random text, which no backup can make smaller by much, in a table with three indexes. */
function fillDatabase() {
  const size = () => Number(sql(PROJECT, "SELECT pg_database_size(current_database())")[0][0]);
  const wanted = 1.5e9 * scale;
  for (let round = 0; size() < wanted; round += 1)
    sql(
      PROJECT,
      `INSERT INTO audit_events (id, "organizationId", "actorType", action, "targetType", "targetId", outcome, metadata)
       SELECT 'fill-${round}-' || i, 'nobody', 'system', 'rehearsal.fill', 'nothing', md5(i::text), 'success',
         jsonb_build_object('text', (SELECT string_agg(md5(random()::text || i || j), '') FROM generate_series(1, 40) j))
       FROM generate_series(1, 50000) i`,
    );
  sql(PROJECT, "VACUUM ANALYZE audit_events");
  return size();
}

/**
 * Every file of the volume: type, mode, owner, time, path and link, and the content of each one.
 * The folders of the computers that are on are left out, because programs write there.
 */
function filesNow(name) {
  const busy = docker(["ps", "-q", "--filter", "label=rakazo.botId"])
    .split("\n")
    .filter(Boolean)
    .flatMap((id) => JSON.parse(docker(["inspect", "-f", "{{json .HostConfig.Mounts}}", id])) ?? [])
    .flatMap(({ VolumeOptions }) => VolumeOptions?.Subpath ?? []);
  docker([
    ...["run", "--rm", "--network", "none", "-v", `${PROJECT}_appdata:/v:ro`, "-v", `${dir}:/out`],
    ...["-w", "/v", "debian:trixie-slim", "bash", "-euo", "pipefail", "-c"],
    `skip=()
for folder in "$@"; do skip+=(-path "./$folder" -prune -o); done
find . "\${skip[@]}" ! -type s -printf '%y %m %U:%G %T@ %p %l\\n' > /tmp/names
find . "\${skip[@]}" -type f -print0 | xargs -0r -P 4 -n 500 sha256sum > /tmp/contents
LC_ALL=C sort /tmp/names /tmp/contents > "/out/files-${name}"`,
    ...["files", ...busy],
  ]);
  return busy;
}

/** What is not the same as before. New files are fine: the app writes for itself too. */
const compareFiles = (text) =>
  stage(text, () => {
    filesNow("after");
    const { stdout } = spawnSync("comm", ["-23", `${dir}/files-before`, `${dir}/files-after`], {
      ...{ encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, LC_ALL: "C" } },
    });
    // The time of a folder moves when something new appears in it.
    const lost = stdout.split("\n").filter((line) => line && !line.startsWith("d "));
    if (lost.length) throw new Error(`Files changed:\n${lost.slice(0, 20).join("\n")}`);
  });

// The time without the site, seen from outside

const GAPS = `${dir}/gaps`;
let read = 0;
/** How long the site did not answer since the last call, without the time of the test. */
async function closedTime(text, testing = 0) {
  await wait(1500);
  const gaps = readFileSync(GAPS, "utf8").split("\n").filter(Boolean);
  const found = gaps.slice(read).map((line) => Number(line.split(" ")[1]));
  read = gaps.length;
  const seconds = found.reduce((sum, gap) => sum + gap, 0) - testing;
  if (seconds <= 0) throw new Error(`${text}: the site never closed`);
  rows.push([text, seconds]);
  console.log(`MEASURED ${text}: ${minutes(seconds)} (${seconds.toFixed(1)} s)`);
}

/** Forgets every file in memory, so that the next command reads the disk. */
const cold = () =>
  docker([
    ...["run", "--rm", "--privileged", "debian:trixie-slim"],
    ...["bash", "-c", "sync; echo 3 > /proc/sys/vm/drop_caches"],
  ]);

const compareDatabase = (text, before, options) =>
  stage(text, () => {
    const found = differences(before, snapshot(PROJECT, before), options);
    if (found.length) throw new Error(`The database changed:\n- ${found.join("\n- ")}`);
  });

// A release that adds a foreign key on a column used by the previous version can
// only return by restoring the backup. Exercise the documented refusal before
// simulating the owner's choice, and accept no other unexpected incompatibility.
async function checkReturn() {
  const output = await guide("check", { allowFailure: true });
  if (/^Way back: open\./m.test(output)) {
    need(output, /^Checks passed\./m);
    return false;
  }
  need(output, /^Way back: ONLY UNTIL THE SITE OPENS/m);
  need(output, /This update cannot be undone once the site is open/);
  const changes = output
    .slice(output.indexOf("Way back:"))
    .split("\n")
    .filter((line) => line.startsWith("  - "));
  if (changes.length !== 1) throw new Error("Unexpected return constraints");
  need(
    changes[0],
    /^ {2}- public\.task_callbacks has a new rule, .*FOREIGN KEY \("taskId"\) REFERENCES runs\("taskId"\) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID$/,
  );
  for (const step of ["check", "apply"])
    rehearsal.blocks.set(step, `${rehearsal.blocks.get(step).trimEnd()} --accept-no-return`);
  need(await guide("check"), /^Checks passed\./m);
  return true;
}

async function rehearse() {
  await guide("list");
  await guide("list");
  need(readFileSync(values.NEW_ENV, "utf8"), /^RAKAZO_DEPLOYED_MIGRATIONS=\w+,\w+,/m);
  const restore = await checkReturn();
  await verify("The version in use after the check", from, { open: true });
  const before = snapshot(PROJECT);
  await stage("Every file before the update", () => filesNow("before"));
  // Every start gives such a file to the app. That is not a change of the new version.
  inFiles(["bash", "-c", "echo root > web/of-somebody-else"]);

  cold();
  need(await guide("apply"), /^The new version changed no file from before\.$/m);
  const tested = rehearsal.finishedAt;
  await compareDatabase("The update kept every row and value", before);
  await compareFiles("The update kept every file");
  await guide("door-check");
  await verify("The new version, closed", to, { open: false });
  await guide("open");
  await closedTime("Update, without the test", (rehearsal.startedAt - tested) / 1000);
  await verify("The new version, open", to, { open: true });
  const previous = restore ? structuredClone(data) : data;
  await write(install(true), data, "on the new version");
  if (restore) {
    need(await guide("return", { allowFailure: true }), /Only the backup is left/);
    await verify("A refused return left the site and new writes intact", to, { open: true });
  }

  cold();
  if (restore) {
    const back = rehearsal.blocks.get("return");
    rehearsal.blocks.set("return", `${back.trimEnd()} --from-backup`);
    need(await guide("return"), /The database of the new version was set aside/);
    rehearsal.blocks.set("return", back);
    data = previous;
  } else await guide("return");
  await closedTime("Return after the site opened");
  if (restore)
    await compareDatabase("The backup restored the original data", before, { worker: true });
  await verify("The previous version with all expected writes", from, { open: true });
  await compareFiles("The return kept every file");
  await write(install(true), data, "after the return");

  need(
    await guide("check"),
    restore ? /^Way back: ONLY UNTIL THE SITE OPENS/m : /^Way back: open\./m,
  );
  const again = snapshot(PROJECT);
  let killed = false;
  await guide("apply", {
    allowFailure: true,
    onText(text, shell) {
      if (killed || !KILLS[point].test(text)) return;
      killed = true;
      // The next step has begun: a lost connection, or a restart of the machine of the operator.
      setTimeout(() => process.kill(-shell.pid, "SIGKILL"), 1500);
    },
  });
  if (!killed) throw new Error("The update was not killed");
  await checkClosed();
  await guide("return");
  await closedTime(`Killed while ${point}, and return`);
  await compareDatabase("The interruption kept every row and value", again, { worker: true });
  await verify("The version from before, after an interruption", from, { open: true });

  await guide("check");
  await guide("apply");
  await verify("The new version again, closed", to, { open: false });
  await guide("open");
  await verify("The new version again, open", to, { open: true });
}

const summary = (error) =>
  rehearsal.summary(
    `Update, killed while ${point}`,
    "Invented data on a machine of GitHub, not on the server. The time is how long the public address did not answer.",
    rows,
    error,
  );

try {
  if (!KILLS[point]) throw new Error(`Choose one of: ${Object.keys(KILLS).join(", ")}`);
  values = writeFiles();
  await stage("The version in use starts", startInUse);
  expected = services(PROJECT);
  data = await stage("Invented people and data", () => seed(install(true)));
  await stage("As many files as on a server", fillFiles);
  const size = await stage("A database as large as on a server", fillDatabase);
  console.log(`Database: ${(size / 1e9).toFixed(2)} GB`);
  await verify("The version in use before the update", from, { open: true });
  writeFileSync(GAPS, "");
  watcher = spawn(process.execPath, [`${import.meta.dirname}/watch-site.mjs`, GAPS], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  await wait(2000);
  await rehearse();
  summary();
} catch (error) {
  console.error(error);
  logs();
  summary(error);
  process.exitCode = 1;
} finally {
  watcher?.kill();
}
