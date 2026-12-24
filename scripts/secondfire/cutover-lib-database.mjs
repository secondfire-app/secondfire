// Finds the database that api and worker really use, and proves that a step works on that one.
//
// The name comes from the DATABASE_URL of the two containers. The PostgreSQL container keeps the
// POSTGRES_DB it was created with, which can name an old database that is still there. An address
// holds a password: only database and role names ever leave this file.
import { containers, docker, lines, listed, PROJECT_LABEL, runDocker } from "./cutover-lib.mjs";

const APP = ["api", "worker"];
/** The login of the app, as the Compose files write it. */
const LOGIN = "rakazo_app";
const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
/** Parameters that would send the connection somewhere else than the address says. */
const MOVED = ["host", "hostaddr", "port", "dbname", "database", "db", "user", "password"].concat([
  "service",
  "options",
]);

/** The database an address names, or undefined when the address is not of the expected shape. */
export function databaseName(address, login, hosts) {
  try {
    const url = new URL(address);
    const name = decodeURIComponent(url.pathname.slice(1));
    const expected =
      !/[\s#]/.test(address) &&
      ["postgres:", "postgresql:"].includes(url.protocol) &&
      decodeURIComponent(url.username) === login &&
      hosts.includes(url.hostname) &&
      ["", "5432"].includes(url.port) &&
      NAME.test(name) &&
      [...url.searchParams].every(
        ([key, value]) =>
          !MOVED.includes(key.toLowerCase()) &&
          (key.toLowerCase() !== "schema" || value === "public"),
      );
    return expected ? name : undefined;
  } catch {
    return undefined;
  }
}

/** The one name in [service, key, name] rows, or a refusal that shows only names. */
function onlyName(found, where) {
  const strange = found
    .filter(([, , name]) => !name)
    .map(([service, key]) => `${key} of ${service}`);
  if (strange.length)
    throw new Error(
      `Missing or not as expected in ${where}: ${listed(strange)}. It must use the login ${LOGIN}, or POSTGRES_USER for DATABASE_MIGRATION_URL, on the PostgreSQL of the same project. The value is hidden because it holds a password.`,
    );
  const names = [...new Set(found.map(([, , name]) => name))];
  if (names.length > 1)
    throw new Error(
      `Different databases in ${where}: ${found.map(([service, key, name]) => `${name} in ${key} of ${service}`).join(", ")}. Find out which one is right first.`,
    );
  return names[0];
}

const environmentOf = (id) =>
  Object.fromEntries(
    JSON.parse(runDocker(["inspect", "-f", "{{json .Config.Env}}", id])).map((line) => [
      line.slice(0, line.indexOf("=")),
      line.slice(line.indexOf("=") + 1),
    ]),
  );

const servicesOf = (project, stopped) =>
  containers(
    [`label=${PROJECT_LABEL}=${project}`, "label=com.docker.compose.oneoff=False"],
    stopped,
  );

/** The settings of api and worker. They hold secrets, so never print one. */
export const environmentsInUse = (project, { stopped = false } = {}) =>
  servicesOf(project, stopped)
    .filter(({ service }) => APP.includes(service))
    .map(({ id }) => environmentOf(id));

/**
 * The database that api and worker of a project use, with its owner and PostgreSQL container. They
 * must be running, or with `stopped` at least still there, as after the closing of the site.
 */
export function databaseInUse(project, { stopped = false } = {}) {
  const found = servicesOf(project, stopped);
  const missing = [...APP, "postgres"].filter(
    (name) => !found.some(({ service }) => service === name),
  );
  if (missing.length)
    throw new Error(
      `"${project}" has no ${stopped ? "" : "running "}container of ${listed(missing)}, so the database in use cannot be read.`,
    );
  const [postgres, ...others] = found.filter(({ service }) => service === "postgres");
  if (others.length) throw new Error(`"${project}" has more than one PostgreSQL container.`);
  const name = onlyName(
    found
      .filter(({ service }) => APP.includes(service))
      .map(({ id, name: container }) => [
        container,
        "DATABASE_URL",
        databaseName(environmentOf(id).DATABASE_URL, LOGIN, ["postgres", postgres.name]),
      ]),
    `the containers of "${project}"`,
  );
  const { POSTGRES_USER: owner = "postgres", POSTGRES_DB: madeWith = owner } = environmentOf(
    postgres.id,
  );
  return { name, owner, madeWith, postgres: postgres.id };
}

/** The database that migrate, api and worker will use with the files passed. */
export function databaseOfFiles(stack) {
  const { postgres } = stack.services;
  const hosts = ["postgres", postgres.container_name ?? `${stack.project}-postgres-1`];
  const owner = postgres.environment?.POSTGRES_USER ?? "postgres";
  const found = ["migrate", ...APP].flatMap((service) => {
    const environment = stack.services[service]?.environment ?? {};
    return [
      ["DATABASE_URL", LOGIN, true],
      ["DATABASE_MIGRATION_URL", owner, service === "migrate"],
      ["REALTIME_DATABASE_URL", LOGIN, false],
    ]
      .filter(([key, , required]) => required || environment[key])
      .map(([key, login]) => [service, key, databaseName(environment[key], login, hosts)]);
  });
  return { name: onlyName(found, `the files passed for "${stack.project}"`), owner };
}

/** Refuses files that would start the app, or its migration, on another database. */
export function requireDatabase(stack, inUse) {
  const files = databaseOfFiles(stack);
  if (files.name !== inUse.name)
    throw new Error(
      `api and worker use the database "${inUse.name}", but with the files you passed they would use "${files.name}". Correct POSTGRES_DB in the environment file, or the Compose file that writes DATABASE_URL.`,
    );
  if (files.owner !== inUse.owner)
    throw new Error(
      `With the files you passed, POSTGRES_USER is not the one that owns the database "${inUse.name}" today.`,
    );
}

/**
 * The database of the project in use before the cutover. Once its containers are gone, the record
 * that cutover-stop.mjs wrote still knows it.
 */
export function databaseBefore(opts, record) {
  const there = servicesOf(opts.sourceProject, true).map(({ service }) => service);
  // An interrupted start can also leave PostgreSQL there twice.
  const whole =
    APP.every((name) => there.includes(name)) &&
    there.filter((name) => name === "postgres").length === 1;
  if (record?.database && !whole) return record.database;
  const { name, owner } = databaseInUse(opts.sourceProject, { stopped: true });
  return { name, owner };
}

/** Rows of text from one query, as the owner. */
export function query({ postgres, owner, name }, sql) {
  const psql = ["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", owner, "-d", name];
  const result = docker(["exec", "-i", postgres, ...psql], sql);
  if (result.status !== 0)
    throw new Error(`The database "${name}" did not answer: ${result.stderr.trim()}`);
  return lines(result.stdout);
}

/** Refuses a database that is not of the app, or whose tables belong to somebody else. */
export function requireOwner(database) {
  const [found] = query(
    database,
    `SELECT concat_ws(' ', to_regclass('public._prisma_migrations') IS NOT NULL,
       (SELECT rolsuper FROM pg_roles WHERE rolname = current_user),
       (SELECT pg_get_userbyid(datdba) = current_user FROM pg_database WHERE datname = current_database())
         AND NOT EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tableowner <> current_user))`,
  );
  const [app, superuser, owns] = found.split(" ").map((value) => value === "t");
  if (!app) throw new Error(`The database "${database.name}" holds no tables of the app.`);
  if (!superuser || !owns)
    throw new Error(
      `The database "${database.name}" or some of its tables do not belong to POSTGRES_USER, or that role is not a superuser. This procedure was never tried like that.`,
    );
}

// What the app writes when it loses a container. Without it, a computer that Pilot's Stop ever
// turned off could never start again: the app waits for that same container, even after Restart.
// Row security is off so that a role it applies to gets an error, not an update that skips rows.
// A version from before Pilot's Stop has no such table. In any other case a missing table means
// that this is not the right database, or that it is damaged.
const PILOT_STOPS = "20270305000000_secondfire_pilot_stops";
const FORGET = `DO $$ BEGIN
  SET LOCAL row_security = off;
  IF to_regclass('public.computers') IS NULL OR to_regclass('public._prisma_migrations') IS NULL THEN
    RAISE EXCEPTION 'it holds no computers of the app, so it is not the right one';
  END IF;
  IF to_regclass('public.secondfire_pilot_burned_starts') IS NULL THEN
    IF EXISTS (SELECT FROM public._prisma_migrations WHERE migration_name = '${PILOT_STOPS}'
        AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
      RAISE EXCEPTION 'secondfire_pilot_burned_starts is missing, but its migration ran';
    END IF;
    RAISE NOTICE 'older than Pilot Stop';
    RETURN;
  END IF;
  UPDATE public.computers c SET
    state = CASE WHEN c.state = 'quarantined' THEN c.state ELSE 'stopped' END,
    "providerRef" = NULL, "runningSince" = NULL, "awakeUntil" = NULL, "lastForegroundAt" = NULL,
    "controlHolder" = 'none', "controlLeaseId" = NULL, "controlLeaseExpiresAt" = NULL,
    "controlBotId" = NULL, "controlUserId" = NULL
  FROM public.secondfire_pilot_burned_starts b
  WHERE b.computer_id = c.id AND b.computer->>'id' = c."providerRef";
END $$;`;

/** Lets the app create again the containers that were removed. */
export function forgetComputers({ postgres, owner, name }) {
  const psql = ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", owner, "-d", name];
  const result = docker(["exec", "-i", postgres, ...psql], FORGET);
  if (result.status !== 0)
    throw new Error(
      `The database "${name}" did not forget the removed computers: ${result.stderr.trim()}`,
    );
  if (result.stderr.includes("older than Pilot Stop"))
    console.log("This version is older than Pilot's Stop: there is no computer to forget.");
}
