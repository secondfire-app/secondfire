#!/usr/bin/env node
// Checks the two commands of the trial install with the real images. Only for a machine of GitHub.
// Needs what prepare.mjs needs. FILES and GIGABYTES decide how large the install is. WITH_OPTIONS=1
// tries the options of a host that has other addresses, services and Compose files.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { docker, sql, wait } from "../rehearsal/client.mjs";
import { PREVIOUS } from "../rehearsal/previous-install.mjs";

const { env } = process;
if (!env.CI) throw new Error("This fills the machine and stops containers. Run it in CI.");
const dir = env.TRIAL_DIR;
const folder = import.meta.dirname;
const key = "invented-key-of-the-check";
writeFileSync(`${env.RUNNER_TEMP}/arkbrain.key`, key, { mode: 0o600 });

const run = (script, args = [], more = {}) => {
  const result = spawnSync(process.execPath, [`${folder}/${script}.mjs`, ...args], {
    ...{ encoding: "utf8", maxBuffer: 1 << 28, env: { ...env, ...more } },
  });
  const output = `${result.stdout}${result.stderr}`;
  console.log(output);
  return { status: result.status, output };
};
const arkbrain = {
  ARKBRAIN_KEY_FILE: `${env.RUNNER_TEMP}/arkbrain.key`,
  ARKBRAIN_TENANT: "00000000-0000-4000-8000-000000000001",
};
const options = env.WITH_OPTIONS === "1";
const socketDir = options ? `${env.RUNNER_TEMP}/another-link` : `${dir}/memory-socket`;
const settings = { CHECK_DUE_MINUTES: "1" };
if (options) {
  mkdirSync(socketDir);
  const added = `${env.RUNNER_TEMP}/added.yml`;
  writeFileSync(added, "services: { api: { labels: { invented: added } } }\n");
  Object.assign(settings, {
    ACCOUNT_ADDRESSES: "elena=https://entry.example",
    RAKAZO_EXTRA_AUTH_ORIGINS: "https://entry.example,https://second.example",
    SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS: "https://entry.example",
    OFF_SERVICES: "first-helper:api,second-helper:worker",
    HOST_COMPOSE_FILES: `host.yml=compose.override.yml,key.yml=mail-key.compose.yml,mail-filter.compose.yml,added.yml=${added}`,
    ARKBRAIN_SOCKET_DIR: socketDir,
    ARKBRAIN_SOCKET_NAME: "another.sock",
    ARKBRAIN_SOCKET_GID: String(process.getgid()),
  });
}
const photograph = (name) => {
  const file = `${env.RUNNER_TEMP}/${name}.json`;
  assert.equal(run("photograph", ["take", file]).status, 0);
  return { file, ...JSON.parse(readFileSync(file, "utf8")) };
};
const compare = (one, two) => run("photograph", ["compare", one.file, two.file]).output;
const step = (text) => console.log(`\n### ${text}`);

/** What the containers say, when something goes wrong. Never their environment. */
function logs() {
  for (const name of docker(["ps", "-a", "--format", "{{.Names}}"]).split("\n").filter(Boolean))
    console.log(
      `##[group]Log of ${name}\n${docker(["logs", "--tail", "60", name], { allowFailure: true, errors: true })}\n##[endgroup]`,
    );
}

try {
  step("The install starts");
  const prepared = run("prepare", [], settings);
  assert.equal(prepared.status, 0);
  const accounts = JSON.parse(readFileSync(`${dir}/accounts.json`, "utf8"));
  assert.equal(statSync(`${dir}/accounts.json`).mode & 0o077, 0);
  for (const { password } of accounts) assert.ok(!prepared.output.includes(password));
  assert.deepEqual(accounts.map(({ email, access }) => `${email} ${access}`).sort(), [
    "ada@example.com limited",
    "elena@example.com limited",
    "marta@example.com full access",
  ]);
  const elena = accounts.find(({ email }) => email.startsWith("elena"));
  assert.equal(elena.address, options ? "https://entry.example" : "https://secondfire.app");
  const services = Object.fromEntries(
    docker([
      ...["ps", "-a", "--filter", `label=com.docker.compose.project=${PREVIOUS.project}`],
      ...["--format", '{{.Label "com.docker.compose.service"}} {{.State}}'],
    ])
      .split("\n")
      .map((line) => line.split(" ")),
  );
  const [stopped, never] = options
    ? ["first-helper", "second-helper"]
    : ["model-api", "model-worker"];
  assert.equal(services[stopped], "exited");
  assert.equal(services[never], undefined);
  const api = docker([
    ...["inspect", `${PREVIOUS.project}-api-1`, "-f", '{{index .Config.Labels "invented"}}'],
  ]);
  assert.equal(api, options ? "added" : "");
  const histories = docker([
    ...["run", "--rm", "--pull", "never", "-v", `${PREVIOUS.project}_appdata:/v:ro`],
    ...["debian:trixie-slim", "find", "/v", "-name", ".bash_history", "-exec", "cat", "{}", "+"],
  ]);
  assert.match(histories, /an invented command/);

  step("It never starts twice on one machine");
  const again = run("prepare", [], { ...settings, TRIAL_DIR: `${dir}-2` });
  assert.equal(again.status, 1);
  assert.match(again.output, /already on this Docker.*Nothing was changed/);

  step("The first photograph shows what was asked");
  const first = photograph("first");
  const files = Object.values(first.volumes).reduce((sum, volume) => sum + volume.files, 0);
  const bytes = first.volumes.appdata.bytes;
  const asked = { files: Number(env.FILES), bytes: Number(env.GIGABYTES) * 1e9 };
  assert.ok(files >= asked.files && files < asked.files * 1.1 + 10_000, `${files} files`);
  assert.ok(bytes > asked.bytes * 0.9 && bytes < asked.bytes * 1.1 + 5e8, `${bytes} bytes`);
  assert.equal(Object.values(first.computers).filter(({ running }) => running).length, 2);
  assert.equal(first.database.notesWaiting, 0);
  assert.equal(first.database.automations.length, 1);

  step("The photograph changed nothing, and the check starts on time");
  await wait(100_000);
  const second = photograph("second");
  const starts = (photo) => photo.database.automations[0].starts;
  assert.equal(second.services.worker.state, "on");
  assert.equal(second.services["front door"].state, "on");
  assert.equal(starts(second), starts(first) + 1, "one start, at the time that was asked");
  assert.equal(second.database.automations[0].modelRuns, 0);
  assert.ok(second.volumes.appdata.newest > first.volumes.appdata.newest, "a program writes");
  const text = compare(first, second);
  assert.match(text, /started 1 times between the two photographs/);
  assert.match(text, /INCREASED {2}public\.messages/);
  assert.match(text, /THE SAME {3}notes 0/);
  assert.match(text, /THE SAME {3}api on, caddy on, front door on,/);
  assert.match(text, new RegExp(`OFF IN BOTH .*${stopped}`));

  step("The note is queued only when asked, and only in this install");
  const elsewhere = run("queue-note", [], { ...arkbrain, TRIAL_DIR: `${dir}-2` });
  assert.equal(elsewhere.status, 1);
  assert.match(elsewhere.output, /was not made by prepare\.mjs.*Nothing was changed/);
  assert.equal(run("queue-note", [], arkbrain).status, 0);
  const queued = photograph("queued");
  assert.match(compare(second, queued), /INCREASED {2}notes: 0 -> 1/);

  step("The queued note goes to Arkbrain with the key that was given");
  const socket = `${socketDir}/${options ? "another.sock" : "memory.sock"}`;
  const asking = new Promise((resolve) => {
    const server = http.createServer((request, response) => {
      const right = request.headers.authorization === `Bearer ${key}`;
      response.writeHead(503, { "content-type": "application/json" }).end("{}");
      resolve({ right, url: request.url, server });
    });
    server.listen(socket, () => chmodSync(socket, 0o660));
  });
  sql(
    PREVIOUS.project,
    `SELECT 1 FROM (SELECT ${PREVIOUS.tables}_queue_memory_sync(organization_id, 0)
     FROM ${PREVIOUS.tables}_organization_memory_connections) AS asked`,
  );
  const reached = await Promise.race([asking, wait(120_000)]);
  assert.ok(reached, "the app did not reach the socket");
  reached.server.closeAllConnections();
  reached.server.close();
  assert.ok(reached.right, "the app used another key");
  assert.equal(photograph("third").database.notesWaiting, 1, "not written, so still waiting");

  step("A service that is off and a front door that is gone are seen");
  const third = photograph("services on");
  docker(["stop", `${PREVIOUS.project}-worker-1`]);
  docker(["rm", "-f", "secondfire-app"]);
  const less = compare(third, photograph("services off"));
  assert.match(less, /CHANGED {4}worker: on -> off/);
  assert.match(less, /GONE {7}front door: it was on/);

  step("With the database off, the photograph says so");
  docker(["stop", `${PREVIOUS.project}-postgres-1`]);
  const off = photograph("off");
  assert.equal(off.database, null);
  assert.match(compare(second, off), /NOT COMPARED: it was off in the second photograph/);
  console.log("\nPassed");
} catch (error) {
  logs();
  console.error(error);
  process.exitCode = 1;
}
