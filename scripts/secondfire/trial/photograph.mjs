#!/usr/bin/env node
// Takes a photograph of the trial install, made only of counts and times, and compares two of them.
// It changes nothing: the database is read in a read-only transaction and the volumes are mounted
// read-only. It never writes a name of a file, a text or a secret.
//
//   EXPECT_DOCKER=<name> node scripts/secondfire/trial/photograph.mjs take <new file>
//   node scripts/secondfire/trial/photograph.mjs compare <first file> <second file>
//
// PROJECT names the install to read, when two of them have a database that is on.
import { readFileSync, writeFileSync } from "node:fs";
import { expectDocker, PROJECT_LABEL } from "../cutover-lib.mjs";
import { docker, quote, sql } from "../rehearsal/client.mjs";
import { newSpelling, PREVIOUS } from "../rehearsal/previous-install.mjs";
import { compare } from "./compare.mjs";
import { HELPER } from "./content.mjs";

const { env } = process;
/** The container of the front door, with the same name before and after the move. */
const FRONT_DOOR = "secondfire-app";
const lines = (text) => text.split("\n").filter(Boolean);

/** The install whose database is on, or the only one that is here. */
function findProject() {
  if (env.PROJECT) return env.PROJECT;
  const found = lines(
    docker([
      ...["ps", "-a", "--filter", "label=com.docker.compose.service=postgres"],
      ...["--format", `{{.Label "${PROJECT_LABEL}"}} {{.State}}`],
    ]),
  )
    .map((line) => line.split(" "))
    .filter(([project]) => [PREVIOUS.project, "secondfire"].includes(project));
  const on = found.filter(([, state]) => state === "running");
  const [one, ...more] = on.length ? on : found;
  if (!one) throw new Error("There is no install of Secondfire here. Name it in PROJECT.");
  if (more.length) throw new Error("There are two installs here. Name one in PROJECT.");
  return one[0];
}

function readDatabase(project) {
  const state = docker(["inspect", "-f", "{{.State.Running}}", `${project}-postgres-1`], {
    allowFailure: true,
  });
  if (state !== "true") return null;
  const read = (text) => sql(project, `SET default_transaction_read_only = on;\n${text};`);
  const names = read(
    `SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname IN ('public', 'graphile_worker') AND c.relkind IN ('r', 'p')
       AND NOT c.relispartition ORDER BY 1, 2`,
  );
  if (!names.length) throw new Error("The database has no table.");
  const count = ([schema, table]) =>
    `SELECT ${quote(newSpelling(`${schema}.${table}`))}, count(*) FROM "${schema}"."${table}"`;
  const tables = Object.fromEntries(
    read(names.map(count).join("\nUNION ALL ")).map(([name, rows]) => [name, Number(rows)]),
  );
  const time = (column) => `to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
  // Every start of a check with "loud" leaves one line of the system in the chat of its bot.
  const automations = read(
    `SELECT r.id, r.active, ${time('r."nextRunAt"')}, count(m.id), ${time('max(m."createdAt")')},
       (SELECT count(*) FROM runs WHERE "routineId" = r.id)
     FROM routines r JOIN threads t ON t."botId" = r."botId"
     LEFT JOIN messages m ON m."threadId" = t.id AND m.role = 'system' AND m."runId" IS NULL
       AND m."createdAt" >= r."createdAt"
     WHERE r.watch->>'loud' = 'true' GROUP BY r.id ORDER BY r."createdAt"`,
  ).map(([id, active, nextDue, starts, lastStart, modelRuns]) => ({
    ...{ id, active: active === "t", nextDue: nextDue || null, starts: Number(starts) },
    ...{ lastStart: lastStart || null, modelRuns: Number(modelRuns) },
  }));
  const jobs = Object.fromEntries(
    read(
      `SELECT task_identifier, count(*) FILTER (WHERE attempts = 0 AND locked_at IS NULL),
         count(*) FILTER (WHERE attempts > 0 OR locked_at IS NOT NULL),
         ${time("min(run_at) AT TIME ZONE 'UTC'")}
       FROM graphile_worker.jobs GROUP BY 1 ORDER BY 1`,
    ).map(([name, waiting, started, nextAt]) => [
      newSpelling(name),
      { waiting: Number(waiting), started: Number(started), nextAt },
    ]),
  );
  const runs = Object.fromEntries(
    read("SELECT status, count(*) FROM runs GROUP BY 1 ORDER BY 1").map(([name, rows]) => [
      name,
      Number(rows),
    ]),
  );
  const notesWaiting = tables["public.secondfire_arkbrain_bot_seeds"] ?? 0;
  return { tables, automations, jobs, runs, notesWaiting };
}

/** Files, bytes and newest change of every volume. Files that go away meanwhile are no error. */
function readVolumes(project) {
  const names = lines(docker(["volume", "ls", "--format", "{{.Name}}"])).sort();
  if (!names.length) return {};
  const script = `for folder in /v/*; do
    find "$folder" -type f -printf '%s %T@\\n' 2>/dev/null |
      awk '{ files++; bytes += $1; if ($2 > newest) newest = $2 }
        END { printf "%.0f %.0f %.0f\\n", files, bytes, newest }'
  done`;
  const width = String(names.length).length;
  const rows = lines(
    docker([
      ...["run", "--rm", "--pull", "never", "--network", "none", "--read-only"],
      ...names.flatMap((name, index) => [
        ...["-v", `${name}:/v/${String(index).padStart(width, "0")}:ro`],
      ]),
      ...[HELPER, "bash", "-c", script],
    ]),
  );
  if (rows.length !== names.length) throw new Error("A volume could not be read.");
  return Object.fromEntries(
    names.map((name, index) => {
      const [files, bytes, newest] = rows[index].split(" ").map(Number);
      // The volumes of the install keep their name when the project gets another one.
      const key = name.startsWith(`${project}_`) ? name.slice(project.length + 1) : name;
      return [key, { files, bytes, newest: newest ? new Date(newest * 1000).toISOString() : null }];
    }),
  );
}

/**
 * The services of the project and the front door, which has a container of its own. The key is the
 * name of the service, because the name of the container changes with the one of the project.
 */
function readServices(project) {
  const label = (name) => `{{.Label "com.docker.compose.${name}"}}`;
  const format = ["{{.ID}}", "{{.Names}}", label("project"), label("service"), label("oneoff")]
    .concat(label("container-number"))
    .join("|");
  const services = {};
  for (const line of lines(docker(["ps", "-a", "--no-trunc", "--format", format]))) {
    const [id, name, owner, service, once, copy] = line.split("|");
    const door = name === FRONT_DOOR;
    if (!door && (owner !== project || !service || once === "True")) continue;
    const [status, startedAt, health] = docker([
      ...["inspect", "-f"],
      "{{.State.Status}} {{.State.StartedAt}} {{if .State.Health}}{{.State.Health.Status}}{{end}}",
      id,
    ]).split(" ");
    const key = door ? "front door" : Number(copy) > 1 ? `${service} (${copy})` : service;
    const words = { running: health === "unhealthy" ? "on, but unhealthy" : "on" };
    // "created", "exited" and "dead" are all off. A paused or restarting one is neither.
    for (const word of ["paused", "restarting"]) words[word] = word;
    services[key] = { state: words[status] ?? "off", startedAt };
  }
  return services;
}

function readComputers() {
  const names = lines(
    docker([
      ...["ps", "-a", "--filter", "label=rakazo.managed=true"],
      ...["--format", "{{.Names}}"],
    ]),
  ).sort();
  return Object.fromEntries(
    names.map((name) => {
      const [running, startedAt] = docker([
        ...["inspect", "-f", "{{.State.Running}} {{.State.StartedAt}}", name],
      ]).split(" ");
      return [name, { running: running === "true", startedAt }];
    }),
  );
}

function take(file) {
  if (!env.EXPECT_DOCKER) throw new Error("Set EXPECT_DOCKER.");
  expectDocker(env.EXPECT_DOCKER);
  const project = findProject();
  const photograph = {
    ...{ version: 1, takenAt: new Date().toISOString(), project },
    ...{ database: readDatabase(project), volumes: readVolumes(project) },
    ...{ services: readServices(project), computers: readComputers() },
  };
  writeFileSync(file, `${JSON.stringify(photograph, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  const { database, volumes, services, computers } = photograph;
  const sum = (list) => list.reduce((total, value) => total + value, 0);
  const starts = database?.automations.map((one) => one.starts).join(", ") || "none";
  console.log(
    `Written: ${file}
Project ${project}, database ${database ? "on" : "OFF, not read"}
${database ? `Rows: ${sum(Object.values(database.tables))} in ${Object.keys(database.tables).length} tables. Starts of the automation: ${starts}. Notes that wait for Arkbrain: ${database.notesWaiting}\n` : ""}Volumes: ${Object.keys(volumes).length}, with ${sum(Object.values(volumes).map((one) => one.files))} files and ${(sum(Object.values(volumes).map((one) => one.bytes)) / 1e9).toFixed(2)} GB
Services that are on, with the front door: ${Object.values(services).filter(({ state }) => state.startsWith("on")).length} of ${Object.keys(services).length}
Computers of the bots that are on: ${Object.values(computers).filter((one) => one.running).length} of ${Object.keys(computers).length}`,
  );
}

function open(file) {
  const photograph = JSON.parse(readFileSync(file, "utf8"));
  if (photograph.version !== 1) throw new Error(`${file} is not a photograph.`);
  return photograph;
}

const [command, first, second, ...rest] = process.argv.slice(2);
try {
  if (command === "take" && first && !second) take(first);
  else if (command === "compare" && second && !rest.length)
    process.stdout.write(compare(open(first), open(second)));
  else throw new Error("Use: take <new file>, or compare <first file> <second file>");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
