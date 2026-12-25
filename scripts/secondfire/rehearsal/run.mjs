#!/usr/bin/env node
// Rehearses docs/secondfire/install-and-rollback.md on an invented install that is shaped like a
// real one, with the real images of both versions. It runs the commands of the guide as they are
// written there. Only for a disposable machine: it uses the real names and ports.
//
//   node scripts/secondfire/rehearsal/run.mjs <before-reopening|after-reopening>
//
// NEXT_CHECKOUT is the checkout of the images to install, when they are older than these scripts.
// Needs EXPECT_DOCKER, PREVIOUS_CHECKOUT, REHEARSAL_DIR, IMAGE, PREVIOUS_TAG and NEXT_TAG, and the images.
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { differences, docker, snapshot } from "./client.mjs";
import {
  check,
  checkClosed,
  checkComputers,
  keepWriting,
  seed,
  stopLikePilot,
  write,
} from "./data.mjs";
import {
  assignments,
  checkout,
  logs,
  portOf,
  Rehearsal,
  requireOwnMachine,
  services,
  setting,
} from "./guide.mjs";
import {
  DATABASE,
  DOOR_PORT,
  LEFTOVER,
  PREVIOUS,
  STACK_PORT,
  startFrontDoor,
  writeHost,
} from "./previous-install.mjs";

const scenario = process.argv[2];
const dockerName = requireOwnMachine(PREVIOUS.project, "secondfire");
const dir = setting("REHEARSAL_DIR");
/** The checkout of the images, which can be older than the scripts and the guide. */
const next = process.env.NEXT_CHECKOUT || checkout;

const rehearsal = new Rehearsal("docs/secondfire/install-and-rollback.md", dir);
const { blocks } = rehearsal;
const stage = rehearsal.stage.bind(rehearsal);
let values;

/** Runs one named command block of the guide, in the shell that the guide prepares. */
async function guide(name) {
  const output = await rehearsal.run(name, values);
  if (blocks.get(name).includes("memory-preflight.sql") && !/^\s*0(\s*\|\s*0){4}\s*$/m.test(output))
    throw new Error("The memory check is not all zero.");
  return output;
}

const windows = [];
let closedAt;
const closing = () => {
  closedAt = Date.now();
};
const opened = (text) => windows.push([text, (Date.now() - closedAt) / 1000]);

// The install

const VERSIONS = {
  previous: { api: PREVIOUS.api, tables: PREVIOUS.tables },
  next: { api: "/api/secondfire", tables: "secondfire" },
};
/** Where the install answers now: the real ports, or the ones for tests while it is closed. */
function install(project, version, open) {
  const ports = open
    ? { door: DOOR_PORT, stack: STACK_PORT }
    : { stack: portOf(`${project}-caddy-1`, 5173) };
  // The front door that was started by hand stays stopped while the site is closed.
  if (!ports.door && project !== PREVIOUS.project) ports.door = portOf("secondfire-app", 8080);
  return { project, ...VERSIONS[version], ...ports };
}

let data;
let expected;
let before;
let handMade;

/** Everything that must hold after each step that starts a version. */
async function verify(text, project, version, { open }) {
  await stage(text, async () => {
    const running = services(project);
    // Closed, no job may run, so everything but the worker.
    const wanted = open ? expected : expected.filter((name) => name !== "worker");
    if (running.join() !== wanted.join())
      throw new Error(`Running: ${running.join(", ")}. Expected: ${wanted.join(", ")}`);
    if (!open) await checkClosed();
    const now = install(project, version, open);
    await check(now, data);
    await checkComputers(now, data);
  });
}

const compare = (text, earlier, project) =>
  stage(text, () => {
    const found = differences(earlier, snapshot(project, earlier));
    if (found.length) throw new Error(`The database changed:\n- ${found.join("\n- ")}`);
  });

async function startPrevious() {
  const files = [...blocks.get("shell").matchAll(/^OLD_FILES=\(\n([\s\S]*?)^\)/gm)][0][1];
  // Nine files, as on the host: the tenth of the guide belongs to the new version.
  const nine = files.split("\n").filter((line) => !line.includes("stack-caddy"));
  const script = `set -euo pipefail\n${assignments(values)}OLD_FILES=(\n${nine.join("\n")})
old() { docker compose -p "$PREVIOUS" --env-file "$OLD_ENV" "\${OLD_FILES[@]}" "$@"; }
up() { old up --no-deps --no-build --pull never "$@"; }
# The shell wins over the environment file: without a name, the container gets the default one.
POSTGRES_DB= up -d --wait postgres
old exec -T postgres createdb -U rakazo ${DATABASE}
for once in migrate data-init computer; do up --exit-code-from "$once" "$once"; done
old exec -T postgres dropdb -U rakazo ${LEFTOVER}
old exec -T postgres createdb -U rakazo -T ${DATABASE} ${LEFTOVER}
# Never with PostgreSQL among them: Compose would make its container again, with the new name.
up -d --wait supervisor
up -d --wait api
up -d --wait worker web caddy
# One service of the model was stopped by a person, the other was never started.
old up -d --no-build --pull never --no-deps model-api
old stop -t 1 model-api`;
  await new Promise((resolve, reject) =>
    spawn("bash", ["-c", script], { stdio: "inherit" }).on("close", (code) =>
      code === 0 ? resolve() : reject(new Error("The previous version did not start")),
    ),
  );
  startFrontDoor(dir);
}

const door = (name) => docker(["inspect", "-f", "{{.Id}}", name], { allowFailure: true });

/** The guide must find the database of the people, whatever the PostgreSQL container names. */
async function findDatabase(block) {
  rehearsal.found = "";
  const output = await guide(block);
  if (!output.endsWith(`\nDB_OWNER=rakazo\nDB_NAME=${DATABASE}\n`))
    throw new Error(`"${block}" found another database.`);
  return output;
}

const postgresOf = (project) => docker(["inspect", "-f", "{{.Id}}", `${project}-postgres-1`]);

/** Makes the backups of the guide. They hold everybody's data, so only their owner may read them. */
async function backUp(block, message) {
  const output = await guide(block);
  if (!output.includes(message)) throw new Error(`"${block}" did not say: ${message}`);
  if (!/Attached files in the volume: [1-9]/.test(output))
    throw new Error(`"${block}" found no attached file`);
  const open = readdirSync(values.BACKUP).filter(
    (name) => statSync(`${values.BACKUP}/${name}`).mode & 0o077,
  );
  if (open.length) throw new Error(`Others can read these backups: ${open.join(", ")}`);
}

/** A good backup of the old database: it restores, and must be refused all the same. */
const refuseLeftover = () =>
  stage("A backup of the old database does not pass", async () => {
    blocks.set(
      "backup-of-leftover",
      `DB_NAME=${LEFTOVER}
dump old > "$BACKUP/leftover.dump"
if node "$TOOLS/scripts/secondfire/cutover-check-backup.mjs" --of previous "\${BACK[@]}" --backup "$BACKUP/leftover.dump"; then
  echo "The backup of the old database passed"; false
fi
DB_NAME=${DATABASE}\n`,
    );
    const output = await guide("backup-of-leftover");
    if (!output.includes(`not a backup of the database in use, "${DATABASE}"`))
      throw new Error("It was refused for another reason");
  });

/** Steps 5 to 18 of the guide, up to the closed site that waits for its test. */
async function installClosed() {
  const postgres = postgresOf(PREVIOUS.project);
  await findDatabase("database");
  await guide("preflight");
  await guide("copy-ahead");
  await verify("The previous version after a copy ahead", PREVIOUS.project, "previous", {
    open: true,
  });
  await guide("memory-before");
  await prepareClosing(install(PREVIOUS.project, "previous", true));
  closing();
  await guide("close");
  await guide("memory-before");
  await checkClosed();
  before = snapshot(PREVIOUS.project);
  await backUp("backup", "The copy of the attached files is identical: ");
  await refuseLeftover();
  if (postgresOf(PREVIOUS.project) !== postgres)
    throw new Error("Something made the PostgreSQL container again");
  await guide("stop");
  const copied = [...(await guide("copy")).matchAll(/Identical: \d+ files, (\d+) bytes/g)];
  if (Math.max(...copied.map(([, bytes]) => Number(bytes))) <= LARGE)
    throw new Error("The copy did not count the large file");
  await guide("migrate");
  await compare("The migration kept every row and value", before, "secondfire");
  await guide("memory-after");
  await guide("switch");
  await guide("door-check");
  await verify("The new version, still closed", "secondfire", "next", { open: false });
}

/** A computer that writes until something stops it, and one that Pilot's Stop turned off. */
const prepareClosing = (now) =>
  stage("One computer writes, another was stopped by Pilot", async () => {
    await keepWriting(now, data);
    await stopLikePilot(now, data);
  });

// More than 2 GiB, almost all of it empty space, like the files of a browser or a database.
const LARGE = 3 * 1024 ** 3;
const addLargeFile = (project) =>
  docker([
    ...["run", "--rm", "--network", "none", "-v", `${project}_appdata:/files`],
    ...["debian:trixie-slim", "bash", "-euc"],
    `cd /files; echo start > large; truncate -s ${LARGE} large; echo end >> large`,
  ]);

async function openNew() {
  await guide("open");
  opened("Install");
  await verify("The new version, open", "secondfire", "next", { open: true });
}

const scenarios = {
  async "before-reopening"() {
    await installClosed();
    await guide("rollback-before");
    await verify("The previous version, still closed", PREVIOUS.project, "previous", {
      open: false,
    });
    await guide("open-before");
    opened("Install and return before reopening");
    if (door("secondfire-app") !== handMade) throw new Error("This is not the same front door");
    await verify("The previous version, open again", PREVIOUS.project, "previous", { open: true });
    const old = install(PREVIOUS.project, "previous", true);
    await write(old, data, "after the first return");
    await installClosed();
    await openNew();
  },

  async "after-reopening"() {
    await installClosed();
    await openNew();
    await write(install("secondfire", "next", true), data, "on the new version");
    await guide("memory-after");
    await findDatabase("database-new");
    await prepareClosing(install("secondfire", "next", true));
    closing();
    await guide("close-new");
    await guide("memory-after");
    await checkClosed();
    before = snapshot("secondfire");
    await backUp("backup-new", "The copy of the files is identical.");
    await guide("database-back");
    await compare("The way back kept every row and value", before, "secondfire");
    await guide("rollback-after");
    await verify("The previous version, still closed", "secondfire", "previous", { open: false });
    await guide("open-after");
    opened("Return after reopening");
    for (const [file, from, to] of [
      [values.OLD_ENV, "", "COMPOSE_PROJECT_NAME=secondfire\n"],
      [
        `${values.OLD_HOST}/compose.override.yml`,
        `name: ${PREVIOUS.project}\n`,
        "name: secondfire\n",
      ],
    ]) {
      const text = readFileSync(file, "utf8");
      writeFileSync(file, from ? text.replace(from, to) : text + to);
    }
    await guide("retire-old-name");
    await verify("The previous version, open", "secondfire", "previous", { open: true });
    await write(install("secondfire", "previous", true), data, "after the second return");

    await findDatabase("database-forward");
    await guide("memory-forward");
    await prepareClosing(install("secondfire", "previous", true));
    closing();
    await guide("close-again");
    await guide("memory-forward");
    await checkClosed();
    before = snapshot("secondfire");
    values.BACKUP = `${dir}/backup-2`;
    mkdirSync(values.BACKUP, { mode: 0o700 });
    await backUp("backup-new", "The copy of the files is identical.");
    await guide("forward-migrate");
    await compare("Going forward kept every row and value", before, "secondfire");
    await guide("forward-start");
    await verify("The new version again, still closed", "secondfire", "next", { open: false });
    await guide("forward-open");
    opened("Forward again");
    await verify("The new version again, open", "secondfire", "next", { open: true });
  },
};

const summary = (error) =>
  rehearsal.summary(
    scenario,
    "**The data is small and invented, and the machine is not the server. These are not the times of a real install.** The time with the site closed also includes the checks of the rehearsal.",
    windows,
    error,
  );

try {
  if (!scenarios[scenario]) throw new Error(`Choose one of: ${Object.keys(scenarios).join(", ")}`);
  values = writeHost({
    ...{
      dir,
      checkout: next,
      tools: checkout,
      previousCheckout: setting("PREVIOUS_CHECKOUT"),
      image: setting("IMAGE"),
    },
    tags: { previous: setting("PREVIOUS_TAG"), next: setting("NEXT_TAG") },
    dockerName,
  });
  await stage("The previous version starts, with a front door made by hand", startPrevious);
  handMade = door("secondfire-app");
  expected = services(PREVIOUS.project);
  const old = install(PREVIOUS.project, "previous", true);
  const named = docker(["exec", `${PREVIOUS.project}-postgres-1`, "printenv", "POSTGRES_DB"]);
  if (named !== LEFTOVER) throw new Error(`The PostgreSQL container names "${named}"`);
  data = await stage("Invented people and data", () => seed(old));
  addLargeFile(PREVIOUS.project);
  await verify("The previous version before the cutover", PREVIOUS.project, "previous", {
    open: true,
  });
  await scenarios[scenario]();
  summary();
} catch (error) {
  console.error(error);
  logs();
  summary(error);
  process.exitCode = 1;
}
