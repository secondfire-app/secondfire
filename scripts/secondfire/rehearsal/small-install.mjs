// A small invented installation for check-cutover.mjs and check-cutover-interruptions.mjs: Compose
// projects, a front door made by hand, a database and bot computers. Needs Docker Compose and the
// local images postgres:18 and debian:trixie-slim. Every container, volume and image it creates
// starts with one unique name, and cleanUp() removes them.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expectDocker, readRecord } from "../cutover-lib.mjs";

// The rehearsal starts and removes containers, so it too says where. On a computer with more than
// one Docker, pass the name of the right one in EXPECT_DOCKER.
export const dockerName = process.env.EXPECT_DOCKER ?? "";
expectDocker(dockerName);

export const id = `sf-cutover-${process.pid}`;
export const before = `${id}-old`;
export const after = `${id}-new`;
export const helperImage = "debian:trixie-slim";
export const badImage = `${id}-bad-tar`;
export const secret = `invented-secret-${id}`;
export const port = 20000 + (process.pid % 6000) * 2;
export const subnet = `10.${128 + (process.pid % 64)}.${(process.pid >> 6) % 256}.0/24`;
export const dir = mkdtempSync(path.join(tmpdir(), `${id}-`));
export const file = (name, text) => {
  writeFileSync(path.join(dir, name), text, { mode: 0o600 });
  return path.join(dir, name);
};

export function docker(args, input) {
  const result = spawnSync("docker", args, { encoding: "utf8", input });
  assert.equal(result.status, 0, `docker ${args.join(" ")}\n${result.stderr}`);
  return result.stdout.trim();
}

/** A service outside the install, with the jobs that wait to write there. Only the worker does. */
const outside = path.join(dir, "outside");
for (const folder of ["queue", "done"]) mkdirSync(path.join(outside, folder), { recursive: true });
// Some images stop with SIGINT, which bash forgets when the program that it waits for goes on.
export const workerDoesJobs = `command: [bash, -c, "trap exit INT TERM; while sleep 0.2; do mv /outside/queue/* /outside/done/ 2>/dev/null; done"]`;
export const workerReaches = `${outside}:/outside`;
export const queueJob = (name) => file(`outside/queue/${name}`, "");
/** With the site closed, a job that waits must go on waiting. */
export async function mustWait(name) {
  await sleep(1500);
  assert.ok(!existsSync(path.join(outside, "done", name)), `${name} ran with the site closed`);
}
export async function mustRun(name) {
  for (let i = 0; i < 50; i += 1) {
    if (existsSync(path.join(outside, "done", name))) return;
    await sleep(200);
  }
  assert.fail(`${name} did not run with the site open`);
}

for (const tag of ["previous", "next"]) docker(["tag", helperImage, `${id}-app:${tag}`]);

/** The database of api and worker, and an old one that only the PostgreSQL container still names. */
export const database = "invented";
export const leftover = "invented_leftover";
// The previous and the next version differ in the image and in the table name, as stage 5 does.
export const rename = (from, to) =>
  `DO $$$$ BEGIN IF to_regclass('${from}_notes') IS NOT NULL THEN ALTER TABLE ${from}_notes RENAME TO ${to}_notes; END IF; END $$$$`;
export const version = (tag, migration) => `
x-sleep: &sleep
  image: ${id}-app:${tag}
  command: [sleep, infinity]
  init: true
services:
  postgres:
    image: postgres:18
    environment:
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
      POSTGRES_DB: \${POSTGRES_DB:-${leftover}}
    volumes: [postgres:/var/lib/postgresql]
    healthcheck: { test: [CMD, pg_isready, -h, 127.0.0.1, -U, postgres], interval: 1s, retries: 60 }
  migrate:
    image: postgres:18
    environment:
      PGPASSWORD: \${POSTGRES_PASSWORD}
      DATABASE_URL: &url postgres://rakazo_app:\${POSTGRES_APP_PASSWORD}@postgres:5432/\${POSTGRES_DB:-${leftover}}
      DATABASE_MIGRATION_URL: postgres://postgres:\${POSTGRES_PASSWORD}@postgres:5432/\${POSTGRES_DB:-${leftover}}
    command: [psql, -h, postgres, -U, postgres, -d, "\${POSTGRES_DB:-${leftover}}", -v, ON_ERROR_STOP=1, -c, "${migration}"]
    depends_on: { postgres: { condition: service_healthy } }
  api:
    <<: *sleep
    environment: { DATABASE_URL: *url }
    volumes: ["appdata:/data", "${dir}/key.json:/key.json:ro"]
    depends_on: { migrate: { condition: service_completed_successfully } }
  worker:
    <<: *sleep
    ${workerDoesJobs}
    environment: { DATABASE_URL: *url }
    volumes: ["${workerReaches}"]
    depends_on: { api: { condition: service_started } }
  caddy:
    <<: *sleep
    ports: ["127.0.0.1:${port}:80"]
    networks: [edge]
  model:
    <<: *sleep
  tunnel:
    <<: *sleep
    profiles: [tunnel]
volumes: { postgres: , appdata: }
networks:
  edge:
    ipam: { config: [{ subnet: ${subnet} }] }
`;
export const previous = file("previous.yml", version("previous", "SELECT 1"));
export const next = file("next.yml", version("next", rename("before", "after")));
export const supervisor = file(
  "supervisor.yml",
  `services: { supervisor: { image: "${helperImage}", command: [sleep, infinity], init: true } }`,
);
export const alias = file(
  "alias.yml",
  "services: { caddy: { networks: { edge: { aliases: [stack-caddy] } } } }",
);
export const key = file("key.json", "{}");
export const doorConfig = file("Caddyfile", ":8080 {\n\treverse_proxy stack-caddy:80\n}\n");
export const door = (project) => `
name: ${id}-door
services:
  door:
    image: ${helperImage}
    container_name: ${id}-door
    command: [sleep, infinity]
    init: true
    ports: ["127.0.0.1:${port + 1}:8080"]
    volumes: ["./Caddyfile:/Caddyfile:ro", "\${SECONDFIRE_SITE_DIR:-./public}:/srv/static:ro"]
    networks: [stack-edge]
networks: { stack-edge: { external: true, name: ${project}_edge } }
`;
export const doorBefore = file("door-before.yml", door(before));
export const doorAfter = file("door-after.yml", door(after));
export const site = path.join(dir, "site");
export const emptySite = path.join(dir, "empty-site");
for (const folder of [site, emptySite]) mkdirSync(folder);
file("site/index.html", "hello");
export const envText = [
  // The front door must read the site folder from here, but not take this name.
  `COMPOSE_PROJECT_NAME=${after}`,
  "RAKAZO_IMAGE=secondfire/app",
  `POSTGRES_DB=${database}`,
  "RAKAZO_IMAGE_TAG=rehearsal",
  "COMPOSE_PROFILES=tunnel",
  ...["POSTGRES_PASSWORD", "POSTGRES_APP_PASSWORD"].map((key) => `${key}=${secret}`),
  ...["SANDBOX_SUPERVISOR_TOKEN", "SCREEN_PROXY_SECRET"].map((key) => `${key}=${secret}`),
].join("\n");
export const env = file("env", `${envText}\nSECONDFIRE_SITE_DIR=${site}\n`);
export const envNoSite = file("env-no-site", `${envText}\n`);
export const envEmptySite = file(
  "env-empty-site",
  `${envText}\nSECONDFIRE_SITE_DIR=${emptySite}\n`,
);

/** Starts one of the scripts, and checks that it prints no secret. */
export function start(script, args, { nodeOptions = [], env: extra } = {}) {
  const result = spawnSync(
    process.execPath,
    [
      ...nodeOptions,
      `scripts/secondfire/${/^update-/.test(script) ? "" : "cutover-"}${script}.mjs`,
      ...args,
    ],
    { encoding: "utf8", env: { ...process.env, ...extra } },
  );
  const output = result.stdout + result.stderr;
  assert.ok(!output.includes(secret), `${script} printed a secret`);
  return { ...result, output };
}

/** Runs one of the scripts. `refusal` is what it must say when it has to stop. */
export function run(script, args, refusal, ...nodeOptions) {
  const { output, ...result } = start(script, args, { nodeOptions });
  const what = `${script} ${args.join(" ")}\n${output}`;
  if (refusal) {
    assert.equal(result.status, 1, `should have stopped: ${what}`);
    assert.match(output, refusal);
    assert.doesNotMatch(result.stdout, /copied and verified|is running|is open/);
  } else assert.equal(result.status, 0, what);
  return output;
}
export const projects = (source = before, target = after) => [
  ...["--source-project", source, "--target-project", target, "--expect-docker", dockerName],
];
export const common = [...projects(), "--env-file", env];
export const off = ["--keep-off", "model"];
export const oldDoor = ["--previous-door", `${id}-door`];
export const files = (version) => ["-f", version, "-f", supervisor, "-f", alias];
export const newDoor = ["--front-door-file", doorAfter];
export const forward = [...common, ...files(next), ...newDoor, ...oldDoor, ...off];
// The new front door serves the new project, whichever version runs on it.
export const backward = [...common, ...files(previous), ...newDoor, ...oldDoor, ...off];
export const beforeReopen = ["--mode", "before-reopen", ...backward];
export const afterReopen = ["--mode", "after-reopen", ...backward];
export const without = (args, ...left) => args.filter((arg) => !left.includes(arg));
export const apply = "--apply";

export const doorCompose = (version, ...args) =>
  docker(["compose", "-p", `${id}-door`, "--env-file", env, "-f", version, ...args]);
/** The front door that is running serves the site folder and is still a project of its own. */
export const checkDoor = () => {
  const format = `{{range .Mounts}}{{.Source}} {{end}}{{index .Config.Labels "com.docker.compose.project"}}`;
  const found = docker(["inspect", "-f", format, `${id}-door`]).split(" ");
  assert.deepEqual(found.sort(), [site, doorConfig, `${id}-door`].sort());
};
/** The front door from before: made by hand, on the default bridge and on the edge network. */
export const oldDoorState = (name = `${id}-door`) => {
  const [info] = JSON.parse(docker(["inspect", name]));
  return { id: info.Id, networks: Object.keys(info.NetworkSettings.Networks).sort() };
};
export const compose = (project, version, ...args) =>
  docker([...["compose", "-p", project, "--env-file", env, ...files(version), ...args]]);
export const down = (project) => compose(project, next, "--profile", "*", "down");
export const sql = (project, query) =>
  compose(
    ...[
      project,
      next,
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "postgres",
      "-d",
      database,
      "-XAtqc",
      query,
    ],
  );
export const names = (project, table) =>
  sql(project, `SELECT string_agg(name, ',' ORDER BY id) FROM ${table}_notes`);
/** Which containers the app still expects. */
export const expected = (project) =>
  sql(
    project,
    `SELECT string_agg(concat(id, ' ', state, ' ', coalesce("providerRef", 'none')), ',' ORDER BY id) FROM computers`,
  );
/** Steps 13 and 14 of the guide. */
export const migrate = () => {
  compose(after, next, "up", "-d", "--wait", "postgres");
  compose(after, next, "up", "--no-deps", "--exit-code-from", "migrate", "migrate");
  assert.match(sql(after, "SELECT to_regclass('after_notes')"), /after_notes/);
};
export const inVolume = (volume, script) =>
  docker([
    "run",
    "--rm",
    "--network",
    "none",
    "-v",
    `${volume}:/v`,
    "-w",
    "/v",
    helperImage,
    "bash",
    "-euc",
    script,
  ]);
/**
 * Fingerprint of a volume, made without the scripts that it judges: type, mode, owner, time, name
 * and link target of every entry, root included, and the SHA-256 of every file. Sockets are left
 * out: they only exist while a program runs.
 */
export const fingerprint = (volume) =>
  inVolume(
    volume,
    `{
  find . ! -type s -printf '%y %m %U %G %T@ %p -> %l\\0' | LC_ALL=C sort -z
  find . -type f -print0 | LC_ALL=C sort -z | xargs -0r sha256sum -z --
} | sha256sum | cut -d' ' -f1`,
  );
/** Puts a program before the one with the same name, in an image of its own. */
function makeImage(program, script) {
  docker(["create", "--name", badImage, helperImage]);
  chmodSync(file(program, script), 0o755);
  docker(["cp", path.join(dir, program), `${badImage}:/usr/local/bin/${program}`]);
  docker(["commit", badImage, badImage]);
}
/** An image whose tar says that all is well and leaves another content in the file "hard". */
export function makeBadTar() {
  const tar = `#!/bin/bash\n: 2>/dev/null > /src/written\n/usr/bin/tar "$@" || exit\n[[ $* != *-x* ]] || { [ ! -e /dst/hard ] || echo HELLO > /dst/hard; }\n`;
  makeImage("tar", tar);
}
/** An image whose perl says first how much of the machine it may use. */
export const makeWatchedPerl = () =>
  makeImage(
    "perl",
    `#!/bin/bash
echo "perl nice=$(nice) disk=$(ionice) cpu=$(cat /sys/fs/cgroup/cpu.max) memory=$(cat /sys/fs/cgroup/memory.max) $*" >&2
exec /usr/bin/perl "$@"
`,
  );
export const createVolume = (project, key, ...options) =>
  docker([
    ...["volume", "create", "--label", `com.docker.compose.project=${project}`],
    ...["--label", `com.docker.compose.volume=${key}`, ...options, `${project}_${key}`],
  ]);
export const removeVolumes = (...volumes) => docker(["volume", "rm", ...volumes]);
export const running = (filter) =>
  docker(["ps", "--filter", filter, "--format", "{{.Names}} {{.Ports}}"]);
/** Whether the stack and the front door answer on their real ports. */
export const isOpen = () => {
  const ports = running(`name=${id}`);
  const found = [port, port + 1].map((number) => ports.includes(`127.0.0.1:${number}->`));
  assert.equal(found[0], found[1], ports);
  return found[0];
};
export const computer = (name, volume, ...options) =>
  docker([
    ...["run", "-d", "--init", "--name", `${id}-${name}`, ...options],
    ...["--mount", `type=volume,src=${volume},dst=/home/bot,volume-subpath=homes/bot`],
    ...[helperImage, "sleep", "infinity"],
  ]);
export const exists = (container) =>
  Boolean(docker(["ps", "-aq", "--filter", `name=^${container}$`]));
export const record = () =>
  readRecord({ sourceProject: before, targetProject: after, helperImage });
export const saveRecord = (value) =>
  docker(
    [
      ...["run", "--rm", "-i", "-v", `${after}-cutover:/record`, helperImage],
      ...["bash", "-c", "cat > /record/record.json"],
    ],
    JSON.stringify(value),
  );
export const step = (text) => console.log(`- ${text}`);

export const oldData = `${before}_appdata`;
export const newData = `${after}_appdata`;
export const oldDatabase = `${before}_postgres`;
export const newDatabase = `${after}_postgres`;

export function cleanUp() {
  const list = (args) => spawnSync("docker", args, { encoding: "utf8" }).stdout.split("\n");
  const remove = (args, found) => {
    const own = found.filter((name) => name.startsWith(id));
    if (own.length) spawnSync("docker", [...args, ...own]);
  };
  remove(["rm", "-f"], list(["ps", "-a", "--format", "{{.Names}}"]));
  remove(["volume", "rm"], list(["volume", "ls", "--format", "{{.Name}}"]));
  remove(["network", "rm"], list(["network", "ls", "--format", "{{.Name}}"]));
  remove(["rmi"], list(["images", "--format", "{{.Repository}}:{{.Tag}}"]));
  rmSync(dir, { recursive: true, force: true });
}

/** The previous version, open, with the front door that somebody started by hand. */
export function startPrevious() {
  // The container is made while the settings name no database, so it keeps the old name for good.
  const unnamed = file("env-unnamed", envText.replace(`POSTGRES_DB=${database}\n`, ""));
  const up = ["up", "-d", "--wait", "--no-deps"];
  docker([
    ...["compose", "-p", before, "--env-file", unnamed, ...files(previous)],
    ...[...up, "postgres"],
  ]);
  const psql = ["exec", "-T", "postgres", "psql", "-U", "postgres", "-c"];
  compose(before, previous, ...psql, `CREATE DATABASE ${database}`);
  compose(before, previous, "up", "--no-deps", "--exit-code-from", "migrate", "migrate");
  const rest = ["api", "worker", "caddy", "tunnel", "supervisor"];
  compose(before, previous, "--profile", "tunnel", ...up, ...rest);
  docker([
    ...["run", "-d", "--init", "--name", `${id}-door`, "-p", `127.0.0.1:${port + 1}:8080`],
    ...[helperImage, "sleep", "infinity"],
  ]);
  docker(["network", "connect", "--alias", "front", `${before}_edge`, `${id}-door`]);
}

/** What people wrote before the cutover, and one bot computer that is on. */
export function fillPrevious() {
  sql(before, "CREATE TABLE before_notes (id serial, name text)");
  sql(before, "INSERT INTO before_notes (name) VALUES ('ada'), ('nora')");
  // Two computers of the app: Pilot's Stop turned the first one off, once.
  sql(
    before,
    `CREATE TABLE computers (id text, state text, "providerRef" text, "runningSince" date,
       "awakeUntil" date, "lastForegroundAt" date, "controlHolder" text, "controlLeaseId" text,
       "controlLeaseExpiresAt" date, "controlBotId" text, "controlUserId" text)`,
  );
  sql(before, "CREATE TABLE secondfire_pilot_burned_starts (computer_id text, computer jsonb)");
  sql(
    before,
    `CREATE TABLE _prisma_migrations (migration_name text, finished_at date, rolled_back_at date);
     INSERT INTO _prisma_migrations VALUES ('20270305000000_secondfire_pilot_stops', now(), NULL)`,
  );
  // One attached file in the volume, used twice, and a transcript, which has no file.
  sql(before, `CREATE TABLE artifacts ("spaceId" text, "storageKey" text)`);
  sql(before, "CREATE TABLE page_images (LIKE artifacts)");
  // The old database has every table and nothing to lose, so a check on it finds no problem.
  sql(before, `DROP DATABASE ${leftover}`);
  sql(before, `CREATE DATABASE ${leftover} TEMPLATE ${database}`);
  sql(
    before,
    `INSERT INTO computers VALUES ('stopped', 'running', 'c1'), ('other', 'running', 'c2')`,
  );
  sql(before, `INSERT INTO secondfire_pilot_burned_starts VALUES ('stopped', '{"id": "c1"}')`);
  sql(before, "INSERT INTO artifacts VALUES ('s1', 'f1'), ('s1', 'meeting-transcript:m1')");
  sql(before, "INSERT INTO page_images VALUES ('s1', 'f1')");
  inVolume(oldData, "mkdir -p artifacts/s1; echo attached > artifacts/s1/f1");
  inVolume(
    oldData,
    "mkdir -p homes/bot; echo hello > homes/bot/$'two\\nlines'; ln homes/bot/* hard; ln -s hard soft; mkfifo pipe; echo x > run; chmod 4750 run; chown -R 1000:1000 homes; chmod 700 homes; head -c 3M /dev/urandom > big",
  );
  computer("bot", oldData, "--label", "rakazo.botId=bot");
}
