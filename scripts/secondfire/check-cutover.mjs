#!/usr/bin/env node
// Rehearses docs/secondfire/install-and-rollback.md with invented data, in the order of the
// guide, together with the mistakes and interruptions that must not lose anything.
// Needs Docker Compose and the local images postgres:18 and debian:trixie-slim. Every container,
// volume and image it creates starts with one unique name, and is removed at the end.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fingerprint, readRecord } from "./cutover-lib.mjs";

const id = `sf-cutover-${process.pid}`;
const before = `${id}-old`;
const after = `${id}-new`;
const helperImage = "debian:trixie-slim";
const badImage = `${id}-bad-tar`;
const secret = `invented-secret-${id}`;
const port = 20000 + (process.pid % 6000) * 2;
const dir = mkdtempSync(path.join(tmpdir(), `${id}-`));
const file = (name, text) => {
  writeFileSync(path.join(dir, name), text, { mode: 0o600 });
  return path.join(dir, name);
};

function docker(args, input) {
  const result = spawnSync("docker", args, { encoding: "utf8", input });
  assert.equal(result.status, 0, `docker ${args.join(" ")}\n${result.stderr}`);
  return result.stdout.trim();
}

// The previous and the next version differ in the table name, as stage 5 does.
const rename = (from, to) =>
  `DO $$$$ BEGIN IF to_regclass('${from}_notes') IS NOT NULL THEN ALTER TABLE ${from}_notes RENAME TO ${to}_notes; END IF; END $$$$`;
const version = (migration) => `
x-sleep: &sleep
  image: ${helperImage}
  command: [sleep, infinity]
  init: true
services:
  postgres:
    image: postgres:18
    environment:
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
    volumes: [postgres:/var/lib/postgresql]
    healthcheck: { test: [CMD, pg_isready, -h, 127.0.0.1, -U, postgres], interval: 1s, retries: 60 }
  migrate:
    image: postgres:18
    environment: { PGPASSWORD: "\${POSTGRES_PASSWORD}" }
    command: [psql, -h, postgres, -U, postgres, -v, ON_ERROR_STOP=1, -c, "${migration}"]
    depends_on: { postgres: { condition: service_healthy } }
  api:
    <<: *sleep
    volumes: [appdata:/data]
    depends_on: { migrate: { condition: service_completed_successfully } }
  caddy:
    <<: *sleep
    ports: ["127.0.0.1:${port}:80"]
    networks: [edge]
  tunnel:
    <<: *sleep
    profiles: [tunnel]
volumes: { postgres: , appdata: }
networks: { edge: }
`;
const previous = file("previous.yml", version("SELECT 1"));
const next = file("next.yml", version(rename("before", "after")));
const supervisor = file(
  "supervisor.yml",
  `services: { supervisor: { image: "${helperImage}", command: [sleep, infinity], init: true } }`,
);
const door = (project) => `
name: ${id}-door
services:
  door:
    image: ${helperImage}
    container_name: ${id}-door
    command: [sleep, infinity]
    init: true
    ports: ["127.0.0.1:${port + 1}:8080"]
    networks: [stack-edge]
networks: { stack-edge: { external: true, name: ${project}_edge } }
`;
const doorBefore = file("door-before.yml", door(before));
const doorAfter = file("door-after.yml", door(after));
const envText = [
  "RAKAZO_IMAGE=secondfire/app",
  "RAKAZO_IMAGE_TAG=rehearsal",
  "COMPOSE_PROFILES=tunnel",
  ...["POSTGRES_PASSWORD", "POSTGRES_APP_PASSWORD"].map((key) => `${key}=${secret}`),
  ...["SANDBOX_SUPERVISOR_TOKEN", "SCREEN_PROXY_SECRET"].map((key) => `${key}=${secret}`),
].join("\n");
const env = file("env", `${envText}\n`);

/** Runs one of the scripts. `refusal` is what it must say when it has to stop. */
function run(script, args, refusal) {
  const result = spawnSync(
    process.execPath,
    [`scripts/secondfire/cutover-${script}.mjs`, ...args],
    {
      encoding: "utf8",
    },
  );
  const output = result.stdout + result.stderr;
  assert.ok(!output.includes(secret), `${script} printed a secret`);
  const what = `${script} ${args.join(" ")}\n${output}`;
  if (refusal) {
    assert.equal(result.status, 1, `should have stopped: ${what}`);
    assert.match(output, refusal);
    assert.doesNotMatch(result.stdout, /copied and verified|is running|is open/);
  } else assert.equal(result.status, 0, what);
  return output;
}
const projects = (source = before, target = after) => [
  ...["--source-project", source, "--target-project", target],
];
const common = [...projects(), "--env-file", env];
const forward = [...common, "-f", next, "-f", supervisor, "--front-door-file", doorAfter];
const backward = [...common, "-f", previous, "-f", supervisor];
const beforeReopen = [...["--mode", "before-reopen", ...backward, "--front-door-file", doorBefore]];
// The front door of the new checkout serves the new project, whichever version runs on it.
const afterReopen = ["--mode", "after-reopen", ...backward, "--front-door-file", doorAfter];
const apply = "--apply";

const compose = (project, version, ...args) =>
  docker([
    ...["compose", "-p", project, "--env-file", env, "-f", version, "-f", supervisor, ...args],
  ]);
const down = (project) => compose(project, next, "--profile", "*", "down");
const sql = (project, query) =>
  compose(...[project, next, "exec", "-T", "postgres", "psql", "-U", "postgres", "-XAtqc", query]);
const names = (project, table) =>
  sql(project, `SELECT string_agg(name, ',' ORDER BY id) FROM ${table}_notes`);
/** Steps 13 and 14 of the guide. */
const migrate = () => {
  compose(after, next, "up", "-d", "--wait", "postgres");
  compose(after, next, "up", "--no-deps", "--exit-code-from", "migrate", "migrate");
  assert.match(sql(after, "SELECT to_regclass('after_notes')"), /after_notes/);
};
const inVolume = (volume, script) =>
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
const print = (volume) => fingerprint({ targetProject: id, helperImage }, volume).digest;
const createVolume = (project, key, ...options) =>
  docker([
    ...["volume", "create", "--label", `com.docker.compose.project=${project}`],
    ...["--label", `com.docker.compose.volume=${key}`, ...options, `${project}_${key}`],
  ]);
const removeVolumes = (...volumes) => docker(["volume", "rm", ...volumes]);
const running = (filter) => docker(["ps", "--filter", filter, "--format", "{{.Names}} {{.Ports}}"]);
/** Whether the stack and the front door answer on their real ports. */
const isOpen = () => {
  const ports = running(`name=${id}`);
  const found = [port, port + 1].map((number) => ports.includes(`127.0.0.1:${number}->`));
  assert.equal(found[0], found[1], ports);
  return found[0];
};
const computer = (name, volume, ...options) =>
  docker([
    ...["run", "-d", "--init", "--name", `${id}-${name}`, ...options],
    ...["--mount", `type=volume,src=${volume},dst=/home/bot,volume-subpath=homes/bot`],
    ...[helperImage, "sleep", "infinity"],
  ]);
const exists = (container) => Boolean(docker(["ps", "-aq", "--filter", `name=^${container}$`]));
const step = (text) => console.log(`- ${text}`);

const oldData = `${before}_appdata`;
const newData = `${after}_appdata`;
const oldDatabase = `${before}_postgres`;
const newDatabase = `${after}_postgres`;

function cleanUp() {
  const list = (args) => spawnSync("docker", args, { encoding: "utf8" }).stdout.split("\n");
  const remove = (args, found) => {
    const own = found.filter((name) => name.startsWith(id));
    if (own.length) spawnSync("docker", [...args, ...own]);
  };
  remove(["rm", "-f"], list(["ps", "-a", "--format", "{{.Names}}"]));
  remove(["volume", "rm"], list(["volume", "ls", "--format", "{{.Name}}"]));
  remove(["network", "rm"], list(["network", "ls", "--format", "{{.Name}}"]));
  remove(["rmi"], list(["images", "--format", "{{.Repository}}"]));
  rmSync(dir, { recursive: true, force: true });
}

try {
  step("The fingerprint sees every change that matters");
  const sample = `${id}-sample`;
  inVolume(sample, "mkdir d; echo one > $'a\\nb'; echo two > z; ln -s z link; mkfifo pipe");
  let seen = print(sample);
  for (const change of [
    "printf 'TWO\\n' > z; touch -r d z", // Sorted after the name with a line break.
    "chown 7 z",
    "chown 7 d",
    "chmod 700 d",
    "chmod 700 .",
    "rm pipe",
    "ln -sfn d link",
  ]) {
    inVolume(sample, `touch -r . /tmp/t; ${change}; touch -r /tmp/t .`);
    const now = print(sample);
    assert.notEqual(now, seen, change);
    seen = now;
  }

  step("The previous version is running");
  compose(before, previous, "--profile", "tunnel", "up", "-d", "--wait");
  docker(["compose", "-f", doorBefore, "up", "-d"]);
  sql(before, "CREATE TABLE before_notes (id serial, name text)");
  sql(before, "INSERT INTO before_notes (name) VALUES ('ada'), ('nora')");
  inVolume(
    oldData,
    "mkdir -p homes/bot; echo hello > homes/bot/$'two\\nlines'; ln homes/bot/* hard; ln -s hard soft; mkfifo pipe; echo x > run; chmod 4750 run; chown -R 1000:1000 homes; chmod 700 homes; head -c 3M /dev/urandom > big",
  );
  computer("bot", oldData, "--label", "rakazo.botId=bot");
  computer("bot-stopped", oldData, "--label", "rakazo.botId=stopped");
  docker(["stop", "-t", "0", `${id}-bot-stopped`]);
  inVolume(`${id}-other`, "mkdir -p homes/bot");
  computer("bot-other", `${id}-other`, "--label", "rakazo.botId=other");

  step("Step 5: preflight");
  assert.match(run("preflight", forward), /Bot computers to remove, files kept: 2/);
  run("preflight", [...common, "-f", next], /exist today but not in the files.*supervisor/);
  run("preflight", [...forward, "--helper-image", `${id}:none`], /docker pull/);
  run("preflight", [...forward, "--min-free-gb", "999999"], /Not enough free space/);
  const broken = file("broken", `${envText}\nBROKEN="${secret}\n`);
  run("preflight", [...forward, "--env-file", broken], /see line \d+/);
  run("copy-volumes", [...forward, apply], /still has running containers/);

  step("Step 11: the previous project is stopped, a bot computer is still running");
  docker(["compose", "-f", doorBefore, "down"]);
  down(before);
  assert.ok(running(`name=${id}-bot`));
  const originalDatabase = print(oldDatabase);
  computer("stranger", oldData);
  run("copy-volumes", [...forward, apply], /stranger is running and uses/);
  docker(["rm", "-f", `${id}-stranger`]);
  createVolume(before, "extra");
  run("copy-volumes", forward, /not in the Compose files you passed: \S+_extra/);
  removeVolumes(`${before}_extra`);
  inVolume(`${before}_by_hand`, "echo kept > file");

  step("Mistakes with empty new volumes leave the previous ones alone");
  for (const key of ["postgres", "appdata"]) createVolume(after, key);
  const swapped = [...projects(after, before), "--env-file", env, "-f", next, "-f", supervisor];
  run("copy-volumes", [...swapped, apply], /No volume of \S+ holds a PostgreSQL database/);
  run("rollback", [...afterReopen, apply], /never opened/);
  run("rollback", ["--mode", "before-reopen", ...swapped, apply], /holds a PostgreSQL database/);
  inVolume(newData, "echo unknown > file");
  run("copy-volumes", [...forward, apply], /already hold data that no cutover put there/);
  removeVolumes(newData);

  step("Without --apply nothing changes");
  assert.match(run("copy-volumes", forward), /Would copy/);
  assert.ok(exists(`${id}-bot`) && !docker(["volume", "ls", "-q"]).includes(newData));

  step("Step 12: a full disk interrupts the copy");
  const small = ["-o", "type=tmpfs", "-o", "device=tmpfs", "-o", "o=size=1m"];
  createVolume(after, "appdata", ...small);
  run("copy-volumes", [...forward, apply], /No space left/);
  assert.ok(!exists(`${id}-bot`) && !exists(`${id}-bot-stopped`) && exists(`${id}-bot-other`));
  const originalData = print(oldData);
  const intact = () => {
    assert.equal(print(oldDatabase), originalDatabase);
    assert.equal(print(oldData), originalData);
  };
  run("switch", [...forward, apply], /did not finish/);
  run("rollback", [...afterReopen, apply], /never opened/);
  run("copy-volumes", [...swapped, apply], /names swapped/);
  run("rollback", ["--mode", "before-reopen", ...swapped, apply], /names swapped/);
  removeVolumes(newData);

  step("A helper left behind by a killed script blocks a second copy");
  docker(["run", "-d", "--name", `${after}-cutover-helper`, helperImage, "sleep", "infinity"]);
  run("copy-volumes", [...forward, apply], /earlier helper is still running/);
  docker(["rm", "-f", `${after}-cutover-helper`]);

  step("A copy that is not identical is refused, and the source cannot be written");
  docker(["create", "--name", badImage, helperImage]);
  const tar = `#!/bin/bash\n: 2>/dev/null > /src/written\ntar=/usr/bin/tar\n$tar "$@" || exit\n[[ $* != *-x* ]] || { [ ! -e /dst/hard ] || echo HELLO > /dst/hard; }\n`;
  file("tar", tar);
  spawnSync("chmod", ["755", path.join(dir, "tar")]);
  docker(["cp", path.join(dir, "tar"), `${badImage}:/usr/local/bin/tar`]);
  docker(["commit", badImage, badImage]);
  run("copy-volumes", [...forward, "--helper-image", badImage, apply], /is not identical/);
  intact();
  run("switch", [...forward, apply], /did not finish/);

  step("Step 12: the copy succeeds");
  run("copy-volumes", [...forward, apply]);
  intact();
  assert.equal(print(newData), originalData);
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
  const lateData = print(oldData);

  step("Steps 13 to 15: migrate, then start closed");
  migrate();
  run("switch", [...forward, apply]);
  assert.equal(isOpen(), false);
  assert.equal(names(after, "after"), "ada,nora");
  const services = running(`label=com.docker.compose.project=${after}`);
  assert.ok(services.includes("supervisor") && !services.includes("tunnel"), services);

  step("Rollback before reopening");
  run("rollback", [...afterReopen, apply], /never opened/);
  assert.match(run("rollback", beforeReopen), /Nothing was changed/);
  run("rollback", [...beforeReopen, apply]);
  assert.equal(isOpen(), false);
  assert.equal(names(before, "before"), "ada,nora");
  run("open", [...backward, "--front-door-file", doorBefore, apply]);
  assert.equal(isOpen(), true);
  sql(before, "INSERT INTO before_notes (name) VALUES ('ivo')");

  step("After it, the old copy cannot go live and nothing is copied back");
  docker(["compose", "-f", doorBefore, "down"]);
  down(before);
  const written = print(oldDatabase);
  run("switch", [...forward, apply], /started again after the copy/);
  run("rollback", [...afterReopen, apply], /never opened/);
  assert.equal(print(oldDatabase), written);

  step("Second attempt: the first one is set aside, then the site opens");
  const firstAttempt = print(newDatabase);
  run("copy-volumes", [...forward, apply]);
  const { setAside } = readRecord({ targetProject: after, helperImage });
  assert.ok(setAside.some(({ volume }) => print(volume) === firstAttempt));
  migrate();
  run("switch", [...forward, apply]);
  run("open", [...forward, apply]);
  assert.equal(isOpen(), true);
  assert.ok(running(`label=com.docker.compose.project=${after}`).includes("tunnel"));
  sql(after, "INSERT INTO after_notes (name) VALUES ('elena')");
  inVolume(newData, "echo new > after-reopen");
  computer("bot-new", newData, "--label", "rakazo.botId=bot");

  step("After reopening, nothing can hide what people wrote");
  run("switch", [...forward, apply], /already opened/);
  run("rollback", [...beforeReopen, apply], /would lose what people wrote/);
  docker(["compose", "-f", doorAfter, "down"]);
  down(after);
  run("copy-volumes", [...forward, apply], /already opened/);

  step("Rollback after reopening: reverse the database, start the previous version");
  compose(after, next, "up", "-d", "--wait", "postgres");
  sql(after, "ALTER TABLE after_notes RENAME TO before_notes");
  run("rollback", [...afterReopen, apply]);
  assert.ok(!exists(`${id}-bot-new`) && exists(`${id}-bot-other`));
  assert.equal(isOpen(), false);
  assert.equal(names(after, "before"), "ada,nora,ivo,elena");
  assert.equal(inVolume(newData, "cat after-reopen"), "new");
  run("open", [...backward, "--front-door-file", doorAfter, apply]);
  assert.equal(isOpen(), true);

  step("Forward again: an ordinary update on the same volumes");
  compose(after, next, "up", "-d", "--wait");
  assert.equal(names(after, "after"), "ada,nora,ivo,elena");

  step("Every earlier copy is still there");
  assert.equal(print(oldDatabase), written);
  assert.equal(print(oldData), lateData);
  assert.equal(inVolume(`${before}_by_hand`, "cat file"), "kept");
  for (const { volume, digest } of setAside) assert.equal(print(volume), digest);
  console.log("The whole cutover rehearsal passed.");
} finally {
  cleanUp();
}
