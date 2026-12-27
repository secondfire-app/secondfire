import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { differences, Person } from "../secondfire/rehearsal/client.mjs";
import { compare } from "../secondfire/trial/compare.mjs";
import { makeFolder } from "../secondfire/trial/empty-machine.mjs";
import {
  openDoor,
  readAddresses,
  readComposeFiles,
  readOffServices,
  readSocketName,
} from "../secondfire/trial/options.mjs";

const root = path.resolve(import.meta.dirname, "../..");
// Stands for Docker: it answers the questions about the host and writes down every command.
const DOCKER = `#!/bin/sh
echo "$*" >> "$FAKE_DIR/log"
case "$*" in
  "context show") echo chosen ;;
  "context inspect"*) echo unix:///invented.sock ;;
  info*) echo invented-host ;;
  "ps -a --no-trunc"*) echo "$FAKE_SERVICES" ;;
  "ps -a --filter label=com.docker.compose.service=postgres"*) echo "$FAKE_POSTGRES" ;;
  "ps -a"*) echo "$FAKE_PS" ;;
  "volume ls"*) echo "$FAKE_VOLUME" ;;
  "network ls"*) echo "$FAKE_NETWORK" ;;
  "inspect "*sleeping) echo "exited 2026-01-01T09:00:00Z " ;;
  "inspect "*sick) echo "running 2026-01-01T09:00:00Z unhealthy" ;;
  "inspect "*working) echo "running 2026-01-01T09:00:00Z healthy" ;;
  "inspect "*) echo "$FAKE_API" ;;
  *) echo "unexpected: docker $*" >&2; exit 1 ;;
esac
`;

function runTrial(script, extra, { args = () => [], before = () => ({}), after = () => {} } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "trial-"));
  try {
    writeFileSync(path.join(dir, "docker"), DOCKER);
    chmodSync(path.join(dir, "docker"), 0o755);
    const {
      DOCKER_HOST: _host,
      DOCKER_CONTEXT: _context,
      EXPECT_DOCKER: _name,
      ...env
    } = process.env;
    const trial = path.join(dir, "trial");
    const result = spawnSync(
      process.execPath,
      [`scripts/secondfire/trial/${script}.mjs`, ...args(trial)],
      {
        ...{ cwd: root, encoding: "utf8" },
        env: {
          ...{ ...env, PATH: `${dir}:${env.PATH}`, FAKE_DIR: dir, TRIAL_DIR: trial },
          ...{ EXPECT_DOCKER: "invented-host", PREVIOUS_CHECKOUT: dir, ...extra, ...before(trial) },
        },
      },
    );
    const calls = readFileSync(path.join(dir, "log"), "utf8").trim().split("\n");
    after(trial);
    return { ...result, calls, made: existsSync(trial) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const prepare = (extra) => runTrial("prepare", extra);

test("stopping releases only lease rows, never their schema or other tables", () => {
  const full = { count: 3, digest: "before", columns: ["key", "fence"] };
  const empty = { ...full, count: 0, digest: "" };
  const before = { "public.leases": full, "public.messages": full };
  const after = { "public.leases": empty, "public.messages": empty };
  assert.deepEqual(differences(before, after), ["public.messages had 3 rows, now 0"]);
  assert.deepEqual(
    differences(before, { ...before, "public.leases": { ...empty, columns: ["key"] } }),
    ["public.leases lost fence"],
  );
});

test("the trial install refuses a machine that has anything of Secondfire", () => {
  for (const [extra, found] of [
    [{ FAKE_PS: "secondfire-app  caddy managed=" }, "container secondfire-app"],
    [{ FAKE_PS: "web acme secondfire/app:1 managed=" }, "container web"],
    [{ FAKE_PS: "web acme registry.example/rakazo/app:1 managed=" }, "container web"],
    [{ FAKE_PS: "box  other:1 managed=true" }, "container box"],
    [{ FAKE_PS: "web acme ghcr.io/secondfire-app/app:0.40.0 managed=" }, "container web"],
    [{ FAKE_PS: "web acme registry.example/org/secondfire:0.40.0 managed=" }, "container web"],
    [{ FAKE_PS: "web acme registry.example/secondfire@sha256:12 managed=" }, "container web"],
    [{ FAKE_VOLUME: "acme-cutover " }, "volume acme-cutover"],
    [{ FAKE_VOLUME: "acme-aside-postgres-1766650000 " }, "volume acme-aside-postgres-1766650000"],
    [{ FAKE_VOLUME: "acme_pgdata\nacme_postgres" }, "volume acme_postgres"],
    [{ FAKE_VOLUME: "secondfire_postgres secondfire" }, "volume secondfire_postgres"],
    [{ FAKE_VOLUME: "other_data other\nacme_appdata acme" }, "volume acme_appdata"],
    [{ FAKE_NETWORK: "bridge \nsecondfire_edge secondfire" }, "network secondfire_edge"],
  ]) {
    const { status, stderr, calls, made } = prepare(extra);
    assert.equal(status, 1);
    assert.ok(stderr.includes(`already on this Docker: ${found}. Nothing was changed.`), stderr);
    assert.ok(calls.every((call) => /^(context|info|ps -a|(volume|network) ls)/.test(call)));
    assert.equal(made, false);
  }
  const other = prepare({ EXPECT_DOCKER: "another-host" });
  assert.match(other.stderr, /not of "another-host"/);
  // Something else on the machine does not stop it: it goes on to its next question.
  const clean = prepare({ FAKE_PS: "secondfires other nginx:1 managed=", FAKE_VOLUME: "db other" });
  assert.match(clean.stderr, /PREVIOUS_CHECKOUT must be at commit|This needs Linux/);
  // Volumes of other programs, and two that are an install only when they are of one project.
  for (const names of ["pgdata", "shop_pgdata\nshop_caddydata\nshop_caddyconfig"].concat([
    "blog_postgres\nshop_pgdata\nshop_ingress",
    "shop_postgres",
  ]))
    assert.match(prepare({ FAKE_VOLUME: names }).stderr, /must be at commit|This needs Linux/);
});

test("the folder of the trial is made only when nothing refuses the machine", () => {
  const parent = mkdtempSync(path.join(tmpdir(), "trial-"));
  try {
    const dir = path.join(parent, "new");
    assert.throws(() => makeFolder(dir, { free: 2, needed: 12 }), /2\.0 GB free.*Nothing was/);
    assert.equal(existsSync(dir), false);
    makeFolder(dir, { free: 20, needed: 12 });
    assert.equal(existsSync(dir), true);
    assert.throws(() => makeFolder(parent, { free: 20, needed: 12 }), /must be empty/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

const photo = (more = {}) => ({
  ...{ version: 1, takenAt: "2026-01-01T10:00:00.000Z", project: "one" },
  database: {
    tables: { "public.messages": 10, "public.runs": 0, "public.bots": 3 },
    automations: [
      { id: "check", active: true, starts: 2, lastStart: "10:00", nextDue: "10:05", modelRuns: 0 },
    ],
    ...{ jobs: { "routine.wakeup": { waiting: 1, started: 0 } }, runs: {}, notesWaiting: 1 },
  },
  volumes: { appdata: { files: 1000, bytes: 9e9 } },
  computers: { a: { running: true, startedAt: "1" }, b: { running: true, startedAt: "1" } },
  ...more,
});

test("the comparison says what increased, decreased and stayed the same", () => {
  const after = photo({
    volumes: { appdata: { files: 900, bytes: 9e9 }, one_appdata: { files: 1000, bytes: 9e9 } },
    computers: { a: { running: true, startedAt: "2" }, b: { running: false, startedAt: "1" } },
  });
  after.database.tables = { "public.messages": 12, "public.bots": 3, "public.added": 1 };
  after.database.automations[0].starts = 5;
  after.database.notesWaiting = 0;
  const text = compare(photo(), after);
  for (const line of [
    "Automation check: started 3 times between the two photographs (2 -> 5)",
    "INCREASED  public.messages: 10 -> 12 (+2)",
    "NEW        public.added: 1",
    "GONE       public.runs: it was 0",
    "THE SAME   public.bots 3",
    "DECREASED  notes: 1 -> 0 (-1)",
    "DECREASED  appdata: 1,000 -> 900 (-100)",
    "THE SAME   appdata 9.00 GB",
    "RESTARTED  a: on, last start 2",
    "CHANGED    b: on -> off",
    "Computers of the bots (on: 2 -> 1)",
  ])
    assert.ok(text.includes(line), `${line}\nis not in\n${text}`);
});

test("a check that is off, and a database that is off, never look like no change", () => {
  const paused = photo();
  Object.assign(paused.database.automations[0], { active: false, nextDue: null });
  assert.match(compare(photo(), paused), /it is TURNED OFF/);
  const text = compare(photo(), photo({ database: null }));
  assert.match(text, /NOT COMPARED: it was off in the second photograph/);
  assert.doesNotMatch(text, /Rows of each table/);
});

test("the note is queued only in the install of prepare.mjs", () => {
  // A site that is on, made by somebody else.
  const { status, stderr, calls } = runTrial("queue-note", { FAKE_API: "true /srv/site/.env" });
  assert.equal(status, 1);
  assert.match(stderr, /was not made by prepare\.mjs.*Nothing was changed/);
  assert.ok(calls.every((call) => /^(context|info|inspect)/.test(call)));
});

test("the note is not queued in an install whose preparation stopped halfway", () => {
  const before = (trial) => {
    mkdirSync(trial);
    writeFileSync(path.join(trial, "accounts.json"), "[]");
    return { FAKE_API: `true ${trial}/old.env` };
  };
  const { status, stderr } = runTrial("queue-note", {}, { before });
  assert.equal(status, 1);
  assert.match(stderr, /did not finish\. Nothing was changed/);
});

const service = (state, startedAt = "1") => ({ state, startedAt });
const usual = {
  ...{ api: service("on"), worker: service("on"), "front door": service("on") },
  ...{ migrate: service("off"), "model-api": service("off") },
};

test("a service that is off, gone or new never looks like no change", () => {
  const text = compare(
    photo({ services: { ...usual, web: service("on"), caddy: service("on") } }),
    photo({
      services: {
        ...{ ...usual, worker: service("off"), "front door": undefined },
        ...{ "model-api": service("on"), added: service("on") },
        ...{ api: service("on, but unhealthy"), caddy: service("on", "2") },
      },
    }),
  );
  for (const line of [
    "CHANGED    worker: on -> off",
    "GONE       front door: it was on",
    "GONE       web: it was on",
    "CHANGED    model-api: off -> on",
    "NEW        added: on",
    "CHANGED    api: on -> on, but unhealthy",
    "RESTARTED  caddy: on, last start 2",
  ])
    assert.ok(text.includes(line), `${line}\nis not in\n${text}`);
});

test("another name of the project and services kept off are no alarm", () => {
  // The new project has other containers, and none for a service that was kept off.
  const services = { api: service("on", "2"), worker: service("on", "2") };
  services["front door"] = service("on", "2");
  services["model-worker"] = service("off", "2");
  const text = compare(photo({ services: usual }), photo({ project: "two", services }));
  const part = text.split("Services and front door\n")[1].split("\n\n")[0];
  assert.equal(
    part,
    `  THE SAME   api on, front door on, worker on
  OFF IN BOTH migrate, model-api, model-worker`,
  );
});

test("a photograph of the earlier version is compared, without the services", () => {
  const now = photo({ services: usual });
  assert.match(
    compare(photo(), now),
    /NOT COMPARED: the first photograph is of an earlier version/,
  );
  assert.match(compare(photo(), now), /THE SAME {3}public\.bots 3/);
  assert.match(compare(now, photo()), /NOT COMPARED: the second photograph/);
});

test("the photograph has the services of the project and the front door, and changes nothing", () => {
  let taken;
  const file = (trial) => `${trial}.json`;
  const { status, stderr, calls } = runTrial(
    "photograph",
    {
      FAKE_POSTGRES: "secondfire exited",
      FAKE_SERVICES: [
        "1-sleeping|secondfire-worker-1|secondfire|worker|False|1",
        "2-working|secondfire-api-1|secondfire|api|False|1",
        "3-sick|secondfire-web-1|secondfire|web|False|1",
        "4-working|secondfire-app|secondfire-app|secondfire-app|False|1",
        "5-working|secondfire-migrate-run-1|secondfire|migrate|True|1",
        "6-working|other-api-1|other|api|False|1",
      ].join("\n"),
    },
    {
      args: (trial) => ["take", file(trial)],
      after: (trial) => {
        taken = JSON.parse(readFileSync(file(trial), "utf8"));
      },
    },
  );
  assert.equal(status, 0, stderr);
  assert.deepEqual(
    Object.fromEntries(Object.entries(taken.services).map(([name, { state }]) => [name, state])),
    { worker: "off", api: "on", web: "on, but unhealthy", "front door": "on" },
  );
  assert.ok(
    calls.every((call) => /^(context|info|ps -a|inspect|volume ls)/.test(call)),
    calls,
  );
});

test("an account enters only from an address that the app admits", () => {
  const address = "https://entry.example";
  const both = {
    RAKAZO_EXTRA_AUTH_ORIGINS: `${address},https://second.example`,
    SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS: address,
    ACCOUNT_ADDRESSES: `elena=${address}`,
  };
  const shell = { ...both };
  const { accounts, hosts } = readAddresses(shell, ["ada", "elena"]);
  // Docker Compose would take them from the shell before the environment file has the limits.
  assert.deepEqual(Object.keys(shell), ["ACCOUNT_ADDRESSES"]);
  assert.deepEqual(accounts, { ada: "https://secondfire.app", elena: address });
  assert.deepEqual(hosts, ["entry.example", "second.example"]);
  for (const name of ["RAKAZO_EXTRA_AUTH_ORIGINS", "SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS"])
    assert.throws(() => readAddresses({ ...both, [name]: "" }, ["elena"]), /Add the address/);
  assert.throws(() => readAddresses({ ...both }, ["ada"]), /knows only/);
  assert.throws(
    () => readAddresses({ RAKAZO_EXTRA_AUTH_ORIGINS: `${address}/path` }, []),
    /takes addresses/,
  );
});

test("services that are off and Compose files have the usual names, or others", () => {
  assert.deepEqual(readOffServices().names, ["model-api", "model-worker"]);
  assert.deepEqual(readOffServices("one:api,two"), {
    names: ["one", "two"],
    sleeping: [["one", "api"]],
  });
  assert.throws(() => readOffServices("a b"), /names of services/);
  assert.deepEqual(
    readComposeFiles().map(({ name }) => name),
    ["compose.override.yml", "mail-key.compose.yml", "mail-filter.compose.yml"],
  );
  assert.deepEqual(readComposeFiles("host.yml=compose.override.yml"), [
    { name: "host.yml", made: "compose.override.yml" },
  ]);
  assert.throws(() => readComposeFiles("mine.yml"), /full\/path/);
});

test("the front door admits an additional address before it refuses the others", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "trial-"));
  try {
    const file = path.join(dir, "Caddyfile");
    writeFileSync(file, readFileSync(path.join(root, "infra/secondfire-app/Caddyfile")));
    openDoor(file, ["entry.example"]);
    const text = readFileSync(file, "utf8");
    const at = text.indexOf("host entry.example");
    assert.ok(at > 0 && at < text.lastIndexOf("respond 404"));
    assert.match(text, /reverse_proxy stack-caddy:5173 \{\n +header_up Host entry\.example/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an account reads and signs in from an additional address as a browser does", async () => {
  const address = "https://entry.example";
  const email = "elena@example.com";
  // Like 0.40.0: a read that names another origin than the site's is refused.
  const server = http.createServer(({ method, headers }, response) => {
    const right =
      headers.host === "entry.example" &&
      (method === "GET" ? headers.origin === undefined : headers.origin === address);
    response.writeHead(right ? 200 : 403, { "content-type": "application/json" });
    response.end(JSON.stringify({ user: { email } }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const install = { door: server.address().port };
    const elena = new Person(install, { email, password: "invented", address });
    assert.equal((await elena.signIn()).email, email);
    // A page of another site does name itself, and the rehearsal checks that it is refused.
    const other = { origin: "https://elsewhere.example" };
    assert.equal((await elena.call("GET", "/", other)).status, 403);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("the socket of Arkbrain has the usual name, or another", () => {
  assert.equal(readSocketName(), "memory.sock");
  assert.equal(readSocketName("another.sock"), "another.sock");
  assert.throws(() => readSocketName("../another.sock"), /no folder/);
});
