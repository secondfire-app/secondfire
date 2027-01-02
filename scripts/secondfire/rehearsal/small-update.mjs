// A small invented install that is already called by its last name, with several versions to update
// it to. Each version is an image with real migration files, and a migrate that follows the rules
// of the app: packages/db/src/database/deferred-migrations.ts. Used by check-update.mjs.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { KEPT_WAITING } from "../update/update-lib-kept.mjs";
import { migrationFiles } from "./migration-files.mjs";
import { releaseMigrations } from "./pending-drops.mjs";
import {
  database,
  dir,
  docker,
  dockerName,
  emptySite,
  file,
  helperImage,
  id,
  port,
  run,
  secret,
  site,
  start,
  subnet,
  workerDoesJobs,
  workerReaches,
} from "./small-install.mjs";

export const project = `${id}-site`;
export const appdata = `${project}_appdata`;
export const backups = path.join(dir, "backups");
mkdirSync(backups, { mode: 0o700 });

const FIRST = {
  "20260101000000_first": `CREATE TYPE mood AS ENUM ('calm', 'loud');
CREATE TABLE notes (id serial PRIMARY KEY, name text NOT NULL, mood mood DEFAULT 'calm', old_choice text DEFAULT 'kept');
CREATE TABLE artifacts ("spaceId" text, "storageKey" text);
CREATE TABLE page_images (LIKE artifacts);
CREATE FUNCTION shout(text) RETURNS text LANGUAGE sql AS 'SELECT upper($1)';
CREATE ROLE rakazo_app LOGIN;
GRANT SELECT, INSERT, UPDATE ON notes TO rakazo_app;`,
};
const SECOND = {
  ...FIRST,
  "20260201000000_colour": "ALTER TABLE notes ADD colour text;",
  "20260202000000_drop_old_choice": "-- deferred\nALTER TABLE notes DROP old_choice;",
  "20260203000000_triggers":
    "CREATE TABLE triggers (id serial PRIMARY KEY, note_id int REFERENCES notes);",
};
const DROP = "20260202000000_drop_old_choice";
const after = (name, sql) => ({ ...FIRST, [`20260301000000_${name}`]: sql });

const part = process.argv[2];
const creditListener = (target) =>
  JSON.stringify(
    part === "credit-return"
      ? [
          "perl",
          "-MIO::Socket::INET",
          "-e",
          "my $server = IO::Socket::INET->new(LocalPort => $ARGV[0], Listen => 8, ReuseAddr => 1) or die $!; while (my $client = $server->accept()) { close $client; }",
          String(target),
        ]
      : ["sleep", "infinity"],
  ).replaceAll("$", () => "$$");
const sixWaiting = part === "kept-six" || part === "credit-return";
const drops = part === "drops" || part === "kept" || sixWaiting;
function releases() {
  const { folders, install } = migrationFiles();
  const { known, done } = releaseMigrations(folders, sixWaiting ? KEPT_WAITING : undefined);
  const migrations = (names) =>
    Object.fromEntries(names.map((name) => [name, readFileSync(folders.get(name), "utf8")]));
  const release = migrations(known);
  const next = { migrations: migrations([...folders.keys()]) };
  return {
    first: { migrations: release, seed: install(done), deployed: done.join(",") },
    second: { migrations: release, api: "echo patch" },
    third: next,
    ...(part === "credit-return" && { sick: { ...next, api: "exit 7" } }),
  };
}

/** Every version: its migrations, and what its api does before it serves. */
const examples = {
  first: { migrations: FIRST },
  second: { migrations: SECOND },
  third: {
    migrations: { ...SECOND, "20260401000000_size": "ALTER TABLE notes ADD size int;" },
  },
  // Has the migrations of the second one, and another program.
  patch: { migrations: SECOND, api: "echo patch" },
  // Each of these leaves something that the first version cannot work with.
  gone: { migrations: after("gone", "ALTER TABLE notes DROP old_choice;") },
  type: { migrations: after("type", "ALTER TABLE notes ALTER id TYPE bigint;") },
  required: {
    migrations: after(
      "required",
      "ALTER TABLE notes ADD size int NOT NULL DEFAULT 1; ALTER TABLE notes ALTER size DROP DEFAULT;",
    ),
  },
  unique: { migrations: after("unique", "CREATE UNIQUE INDEX one_name ON notes (name);") },
  // Rules on a new column too: the first version leaves it empty, or cannot know that it matters.
  empty: {
    migrations: after(
      "empty",
      `ALTER TABLE notes ADD extra text DEFAULT 'x' CHECK (extra IS NOT NULL);
ALTER TABLE notes ALTER extra DROP DEFAULT;`,
    ),
  },
  pair: {
    migrations: after("pair", "ALTER TABLE notes ADD extra text, ADD UNIQUE (name, extra);"),
  },
  right: { migrations: after("right", "REVOKE INSERT ON notes FROM rakazo_app;") },
  harmless: {
    migrations: after(
      "harmless",
      `ALTER TABLE notes ADD extra text UNIQUE, ADD above int REFERENCES notes ON DELETE CASCADE,
  ADD kind text NOT NULL DEFAULT 'a' CHECK (kind IN ('a', 'b'));`,
    ),
  },
  // Its migrate forgets the list at the second start, with other migrations and without.
  forgets: { migrations: SECOND, forgets: true },
  "forgets-one": {
    migrations: { ...FIRST, [DROP]: SECOND[DROP] },
    forgets: true,
  },
  function: { migrations: after("function", "DROP FUNCTION shout(text);") },
  value: {
    migrations: after("value", `ALTER TYPE mood RENAME VALUE 'loud' TO 'noisy';`),
  },
  // Works for the first version, but what people wrote is not the same any more.
  words: { migrations: after("words", "UPDATE notes SET name = name || '!';") },
  broken: { migrations: after("broken", "SELECT 1 / 0;") },
  // Goes well on the trial copy, and fails halfway on the real database.
  late: {
    migrations: after(
      "late",
      `ALTER TABLE notes DROP old_choice;
DO $$ BEGIN IF current_database() = '${database}' THEN RAISE EXCEPTION 'only here'; END IF; END $$;`,
    ),
  },
  slow: {
    migrations: after(
      "slow",
      `ALTER TABLE notes DROP old_choice;
SELECT pg_sleep(CASE WHEN current_database() = '${database}' THEN 60 ELSE 0 END);`,
    ),
  },
  sick: { migrations: SECOND, api: "exit 7" },
  files: { migrations: SECOND, api: "echo more >> /data/note; echo new > /data/later" },
  // A file replaced as most programs do it, and one removed from a folder that gets a new one.
  swap: {
    migrations: SECOND,
    api: "echo two > /data/new; mv /data/new /data/note; cd /data/artifacts/s1; rm f1; echo new > f2",
  },
};

export const VERSIONS = drops ? releases() : examples;

const MIGRATE = `#!/bin/bash
set -euo pipefail
sql() { psql "$DATABASE_MIGRATION_URL" -Xqtv ON_ERROR_STOP=1 "$@" | tr -d ' '; }
sql -c 'SET client_min_messages = error;
CREATE TABLE IF NOT EXISTS _prisma_migrations (migration_name text, finished_at timestamptz, rolled_back_at timestamptz);
CREATE TABLE IF NOT EXISTS _deferred_migrations (name text PRIMARY KEY)'
if [ -n "$(sql -c 'SELECT 1 FROM _prisma_migrations WHERE finished_at IS NULL')" ]; then
  echo "Error: P3009, a migration failed"
  exit 1
fi
old=$(sql -c "SELECT string_agg(migration_name, ',') FROM _prisma_migrations")
cd /app/packages/db/prisma/migrations
for name in *; do
  if [[ ",$old," == *",$name,"* ]]; then continue; fi
  if [ -n "$old" ] && [[ $(head -n 1 "$name/migration.sql") == "-- deferred"* ]]; then
    first=$(sql -c "INSERT INTO _deferred_migrations VALUES ('$name') ON CONFLICT DO NOTHING RETURNING 1")
    if [ -n "$first" ] || { [ -n "\${RAKAZO_DEPLOYED_MIGRATIONS+set}" ] && [[ ",$RAKAZO_DEPLOYED_MIGRATIONS," != *",$name,"* ]]; }; then
      echo "Holding back $name"
      continue
    fi
  fi
  sql -c "INSERT INTO _prisma_migrations VALUES ('$name')"
  sql -f "$name/migration.sql"
  sql -c "UPDATE _prisma_migrations SET finished_at = now() WHERE migration_name = '$name'"
done
`;

for (const [name, { migrations, forgets, api = "true" }] of Object.entries(VERSIONS)) {
  const folder = path.join(dir, `image-${name}`);
  for (const [migration, sql] of Object.entries(migrations)) {
    mkdirSync(path.join(folder, "migrations", migration), { recursive: true });
    writeFileSync(path.join(folder, "migrations", migration, "migration.sql"), `${sql}\n`);
  }
  const migrate = forgets
    ? MIGRATE.replace("{RAKAZO_DEPLOYED_MIGRATIONS+set}", "{NOTHING:-}")
    : MIGRATE;
  writeFileSync(path.join(folder, "migrate"), migrate);
  writeFileSync(path.join(folder, "api"), `${api}\ntouch /ready\nexec sleep infinity\n`);
  writeFileSync(
    path.join(folder, "Dockerfile"),
    `FROM postgres:18
COPY migrations /app/packages/db/prisma/migrations
COPY migrate api /
RUN install -d -o 1000 /empty
ENTRYPOINT []
`,
  );
  docker(["build", "--quiet", "--tag", `${id}-app:${name}`, folder]);
}

const compose = (name) => `
x-app: &app
  image: ${id}-app:${name}
  init: true
  command: [sleep, infinity]
services:
  postgres:
    image: \${POSTGRES_IMAGE:-postgres:18}
    environment: { POSTGRES_PASSWORD: "\${POSTGRES_PASSWORD}", POSTGRES_DB: "\${POSTGRES_DB}" }
    volumes: [postgres:/var/lib/postgresql]
    healthcheck: { test: [CMD, pg_isready, -h, 127.0.0.1, -U, postgres], interval: 1s, retries: 60 }
  migrate:
    <<: *app
    command: [bash, /migrate]
    environment:
      DATABASE_URL: &url postgres://rakazo_app:\${POSTGRES_APP_PASSWORD}@postgres:5432/\${POSTGRES_DB}
      DATABASE_MIGRATION_URL: postgres://postgres:\${POSTGRES_PASSWORD}@postgres:5432/\${POSTGRES_DB}
      # Written as in the Compose file of the app: the value comes from the environment file.
      RAKAZO_DEPLOYED_MIGRATIONS:
    depends_on: { postgres: { condition: service_healthy } }
  api:
    <<: *app
    command: [bash, /api]
    environment: { DATABASE_URL: *url, ENCRYPTION_KEY: "\${ENCRYPTION_KEY}" }
    # Docker gives the root of an empty volume its owner again at every start.
    volumes: [appdata:/data, empty:/empty]
    healthcheck: { test: [CMD, test, -e, /ready], interval: 1s, retries: 20 }
    depends_on: { migrate: { condition: service_completed_successfully } }
  worker:
    <<: *app
    ${workerDoesJobs}
    environment: { DATABASE_URL: *url }
    volumes: [appdata:/data, "${workerReaches}"]
    depends_on: { api: { condition: service_healthy } }
  caddy:
    <<: *app
    command: ${creditListener(80)}
    ports: ["127.0.0.1:${port}:80"]
    networks: { edge: { aliases: [stack-caddy] } }
  model: { <<: *app }
  tunnel: { <<: *app, profiles: [tunnel] }
  # Compose starts the worker for it, also when nobody asks for the worker.
  relay: { <<: *app, network_mode: "service:worker" }
volumes: { postgres: , appdata: , empty: }
networks: { edge: { ipam: { config: [{ subnet: ${subnet} }] } } }
`;
export const files = Object.fromEntries(
  Object.keys(VERSIONS).map((name) => [name, file(`${name}.yml`, compose(name))]),
);
const door = file(
  "door.yml",
  `name: ${id}-door
services:
  door:
    image: ${helperImage}
    container_name: ${id}-door
    command: ${creditListener(8080)}
    init: true
    ports: ["127.0.0.1:${port + 1}:8080"]
    volumes: ["./Caddyfile:/Caddyfile:ro", "\${SECONDFIRE_SITE_DIR:-./public}:/srv/static:ro"]
    networks: [edge]
networks: { edge: { external: true, name: ${project}_edge } }
`,
);

const list = (name) => Object.keys(VERSIONS[name].migrations).join(",");
/** The environment file of a version. `deployed` is the list that it gives to migrate. */
export function envFile(name, deployed, more = {}) {
  const settings = {
    ...{ POSTGRES_DB: database, POSTGRES_PASSWORD: secret, POSTGRES_APP_PASSWORD: secret },
    // Compose reads "$$" as one "$", and writes it twice again when it shows what it read.
    ...{ ENCRYPTION_KEY: `a$$b${secret}`, SECONDFIRE_SITE_DIR: site, COMPOSE_PROFILES: "tunnel" },
    ...(deployed === undefined ? {} : { RAKAZO_DEPLOYED_MIGRATIONS: deployed }),
    ...more,
  };
  const text = Object.entries(settings).map(([key, value]) => `${key}=${value}\n`);
  return file(name, text.join(""));
}
export const siteMissing = { SECONDFIRE_SITE_DIR: emptySite };

const shared = ["--expect-docker", dockerName, "--project", project, "--backups", backups];
const side = (env, version) => ["--env-file", env, "-f", files[version], "--front-door-file", door];
/** The options that update one version to another. `env` replaces an environment file. */
export const between = (from, to, env = {}) => [
  ...[...shared, "--min-free-gb", "1", "--keep-off", "model"],
  ...["--in-use", ...side(env.from ?? envFile(`env-${from}`), from)],
  ...["--next", ...side(env.to ?? envFile(`env-${from}-${to}`, list(from)), to)],
];
export const update = (script, args, refusal) => run(`update-${script}`, args, refusal);
export const startUpdate = (script, args, options) => start(`update-${script}`, args, options);

const SERVICES = ["api", "worker", "relay", "caddy", "tunnel"];
const stack = (version, env, ...args) =>
  docker(["compose", "-p", project, "--env-file", env, "-f", files[version], ...args]);
/** Every service starts again with the environment file as it is now, migrate too. */
export const startAgain = (version, env) =>
  stack(version, env, "up", "-d", "--wait", "--force-recreate", ...SERVICES);
export const startFirst = () => {
  const env = envFile("env-first", VERSIONS.first.deployed);
  if (drops) {
    stack("first", env, "up", "-d", "--wait", "postgres");
    sql(`CREATE ROLE rakazo_app LOGIN;\n${VERSIONS.first.seed}`);
  }
  stack("first", env, "up", "-d", "--wait", ...SERVICES);
  docker(["compose", "--env-file", env, "-f", door, "up", "-d", "--wait"]);
  if (drops) return;
  sql(`INSERT INTO notes (name) VALUES ('ada'), ('nora');
    INSERT INTO artifacts VALUES ('s1', 'f1')`);
  docker([
    ...["run", "--rm", "--network", "none", "-v", `${appdata}:/v`, helperImage, "bash", "-euc"],
    "mkdir -p /v/artifacts/s1 /v/homes/bot; echo attached > /v/artifacts/s1/f1; echo mine > /v/note; echo home > /v/homes/bot/file",
  ]);
};

const postgres = () =>
  docker([
    ...["ps", "-q", "--filter", `label=com.docker.compose.project=${project}`],
    ...["--filter", "label=com.docker.compose.service=postgres"],
  ]);
export const sql = (text, name = database) =>
  docker(
    ["exec", "-i", postgres(), "psql", "-XAtqv", "ON_ERROR_STOP=1", "-U", "postgres", "-d", name],
    text,
  );
export const names = () => sql("SELECT string_agg(name, ',' ORDER BY id) FROM notes");
export const hasColumn = (column) =>
  sql(
    `SELECT count(*) FROM information_schema.columns WHERE table_name = 'notes' AND column_name = '${column}'`,
  ) === "1";
export const databases = () =>
  sql("SELECT datname FROM pg_database WHERE NOT datistemplate ORDER BY 1", "postgres").split("\n");

/**
 * The version whose containers run, and which real ports answer. By label: Compose, killed while it
 * makes a container again, leaves the new one with a name of its own.
 */
export function now() {
  const format =
    '{{.Image}}\t{{.Ports}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.service"}}';
  const rows = docker(["ps", "--format", format])
    .split("\n")
    .map((row) => row.split("\t"))
    .filter(([, , owner]) => [project, `${id}-door`].includes(owner));
  const running = rows.filter(([image]) => image.startsWith(`${id}-app:`));
  const versions = [...new Set(running.map(([image]) => image.split(":")[1]))];
  const open = [port, port + 1].filter((number) =>
    rows.some(([, ports]) => ports.includes(`127.0.0.1:${number}->`)),
  );
  return { versions, open: open.length, services: running.map((row) => row[3]).sort() };
}
/** The site is open, with every service of one version, or closed, and then without the worker. */
export function mustBe(version, open) {
  const services = open ? ["api", "caddy", "relay", "tunnel", "worker"] : ["api", "caddy"];
  assert.deepEqual(now(), { versions: [version], open: open ? 2 : 0, services });
}
