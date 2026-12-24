// Shared helpers for the scripts that move an installation to the Secondfire Compose project.
//
// Two rules hold everywhere:
// - The previous volumes are only ever mounted read-only. Before a volume that holds data is
//   overwritten, it is copied to a set-aside volume, and no script deletes a set-aside volume.
// - Progress lives in one record, in the Docker volume "<target>-cutover". Each script writes that
//   it began before it changes anything, and that it finished only at its end. A step that does
//   not find the record it needs stops, so an interrupted or misordered command never goes live.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PROJECT_NAME = /^[a-z0-9][a-z0-9_-]*$/;
const COMMON_OPTIONS = `
  --expect-docker <name>      Name of the Docker host this must run on, as "docker info" prints it
                              (required with --apply)
  --source-project <name>     Compose project in use before the cutover (required)
  --target-project <name>     New Compose project (default: secondfire)
  --env-file <path>           Compose environment file (required)
  -f, --compose-file <path>   Compose file, repeated in the order the host uses (required)
  --front-door-file <path>    Compose file of the new front door (repeatable)
  --previous-door <name>      Container of the front door in use before the cutover
  --keep-off <service>        Service that is off today and must stay off (repeatable)
  --new-service <service>     Service that is off today and must start (repeatable)
  --helper-image <image>      Local image with bash, tar and sha256sum (default: debian:trixie-slim)
  -h, --help                  Show this help`;

/** Reads the options, runs the script, and turns an error into one line and exit code 1. */
export function runScript({ about, options = {}, extraHelp = "", main }) {
  try {
    const opts = parseArgs(process.argv.slice(2), options);
    if (opts.help) {
      console.log(`${about}\n\nOptions:${extraHelp}${COMMON_OPTIONS}`);
      return;
    }
    expectDocker(opts.expectDocker, Boolean(opts.apply));
    main(opts);
  } catch (error) {
    console.error(`STOPPED: ${error.message}`);
    if (begun) console.error(`It did not finish. Remove the cause, then repeat ${begun}.`);
    process.exitCode = 1;
  }
}

function parseArgs(argv, options) {
  const opts = {
    sourceProject: "",
    targetProject: "secondfire",
    envFile: "",
    composeFiles: [],
    frontDoorFiles: [],
    previousDoor: "",
    keepOff: [],
    newServices: [],
    helperImage: "debian:trixie-slim",
    expectDocker: "",
    help: false,
    ...options,
  };
  const names = {
    "--source-project": "sourceProject",
    "--target-project": "targetProject",
    "--env-file": "envFile",
    "-f": "composeFiles",
    "--compose-file": "composeFiles",
    "--front-door-file": "frontDoorFiles",
    "--previous-door": "previousDoor",
    "--keep-off": "keepOff",
    "--new-service": "newServices",
    "--helper-image": "helperImage",
    "--expect-docker": "expectDocker",
    "--mode": "mode",
    "--min-free-gb": "minFreeGb",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") return { ...opts, help: true };
    if (arg === "--apply" && "apply" in opts) {
      opts.apply = true;
      continue;
    }
    const name = names[arg];
    if (!name || !(name in opts)) throw new Error(`Unknown option: ${arg}`);
    i += 1;
    if (!argv[i] || argv[i].startsWith("--")) throw new Error(`Missing value for ${arg}`);
    if (Array.isArray(opts[name])) opts[name].push(argv[i]);
    else opts[name] = argv[i];
  }
  for (const project of [opts.sourceProject, opts.targetProject])
    if (!PROJECT_NAME.test(project)) throw new Error(`Invalid Compose project name: "${project}"`);
  if (opts.sourceProject === opts.targetProject)
    throw new Error("The source and target Compose projects must differ.");
  if (!opts.envFile) throw new Error("Pass --env-file <path>.");
  if (!opts.composeFiles.length) throw new Error("Pass the Compose files with -f <path>.");
  return opts;
}

// Docker

export function docker(args, input) {
  // COMPOSE_* from the shell would silently override the project and files passed here.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("COMPOSE_")),
  );
  return spawnSync("docker", args, { encoding: "utf8", maxBuffer: 64 << 20, env, input });
}

export function runDocker(args) {
  const result = docker(args);
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`docker ${args[0]} failed (exit ${result.status}): ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/**
 * Shows which Docker answers, and stops when it is not the expected one: a context or DOCKER_HOST
 * left in the shell would send every command to another machine.
 */
export function expectDocker(expected, required = true) {
  const context = runDocker(["context", "show"]);
  // Another terminal can switch the context while this runs.
  if (!process.env.DOCKER_HOST) process.env.DOCKER_CONTEXT = context;
  const name = runDocker(["info", "--format", "{{.Name}}"]);
  const endpoint = runDocker(["context", "inspect", "-f", "{{.Endpoints.docker.Host}}"]);
  console.log(`Docker host: ${name} (context ${context}, ${process.env.DOCKER_HOST || endpoint})`);
  if (expected ? expected === name : !required) return;
  throw new Error(
    expected
      ? `This is the Docker of "${name}", not of "${expected}". Nothing was changed.`
      : `Pass --expect-docker <name>. The Docker that answers now is "${name}": check that it is the right one. Nothing was changed.`,
  );
}

export const lines = (text) => text.split("\n").filter(Boolean);
export const listed = (names) => names.join(", ") || "none";

export const imageExists = (image) => docker(["image", "inspect", image]).status === 0;

/**
 * Runs a bash script with volumes mounted. The fixed name allows one helper at a time: a copy
 * whose script was killed keeps running, and must not overlap a second one.
 */
function helper(opts, mounts, script, input) {
  const name = `${opts.targetProject}-cutover-helper`;
  const result = docker(
    [
      ...["run", "--rm", "-i", "--name", name, "--pull", "never", "--network", "none"],
      ...mounts.flatMap((mount) => ["-v", mount]),
      ...[opts.helperImage, "bash", "-euo", "pipefail", "-c", script],
    ],
    input,
  );
  if (result.status === 0) return result.stdout;
  if (/is already in use/.test(result.stderr))
    throw new Error(
      `An earlier helper is still running. Wait for it to end, or remove it with "docker rm -f ${name}", then repeat the command.`,
    );
  throw new Error(`The helper container failed: ${result.stderr.trim()}`);
}

// Compose

/**
 * Reads the resolved configuration. It holds secrets, and so can the error of a malformed
 * environment file, so neither is ever printed.
 */
export function loadStack(files, envFile, project) {
  const base = [
    "compose",
    ...(project ? ["--project-name", project] : []),
    ...(envFile ? ["--env-file", envFile] : []),
    ...files.flatMap((file) => ["-f", file]),
  ];
  const config = docker([...base, "--profile", "*", "config", "--format", "json"]);
  if (config.status !== 0) {
    const line = /\bline \d+/.exec(config.stderr)?.[0];
    const missing = /required variable (\w+) is missing/.exec(config.stderr)?.[1];
    const hint = missing ? `${missing} is not set` : line ? `see ${line}` : "check both by hand";
    throw new Error(
      `Compose cannot read ${files.join(", ")}${envFile ? ` with ${envFile}` : ""}: ${hint}. Its message is hidden because it can contain secrets.`,
    );
  }
  const { name, services, volumes = {}, networks = {}, secrets = {} } = JSON.parse(config.stdout);
  const active = lines(runDocker([...base, "config", "--services"]));
  return { base, project: name, services, active, volumes, networks, secrets };
}

/** Every service that must be up before these ones. */
function dependencies(stack, names) {
  const found = new Set();
  const visit = (name) => {
    for (const next of Object.keys(stack.services[name]?.depends_on ?? {})) {
      if (found.has(next)) continue;
      found.add(next);
      visit(next);
    }
  };
  names.forEach(visit);
  return found;
}

/** The services to start: the active ones, without those that stay off. */
export function servicesToStart(opts, stack, record) {
  const forgotten = (record?.keepOff ?? []).filter(
    (name) => stack.active.includes(name) && ![...opts.keepOff, ...opts.newServices].includes(name),
  );
  if (forgotten.length)
    throw new Error(
      `These services were off before the cutover: ${listed(forgotten)}. Pass --keep-off for each one, or --new-service to start it.`,
    );
  const start = stack.active.filter((name) => !opts.keepOff.includes(name));
  const needed = dependencies(stack, start);
  const impossible = opts.keepOff.filter((name) => needed.has(name));
  if (impossible.length)
    throw new Error(`These services cannot stay off, others need them: ${listed(impossible)}.`);
  return start;
}

/**
 * Compares the services to start with those that run today. One that is off starts only when the
 * operator says so, or when a running one needs it, like the migration.
 */
export function checkServices(opts, stack) {
  const unknown = [...opts.keepOff, ...opts.newServices].filter((name) => !stack.services[name]);
  if (unknown.length) throw new Error(`The Compose files have no service ${listed(unknown)}.`);
  const now = [
    ...new Set(
      containers([
        `label=${PROJECT_LABEL}=${opts.sourceProject}`,
        "label=com.docker.compose.oneoff=False",
      ]).map(({ service }) => service),
    ),
  ];
  if (!now.length)
    throw new Error(`"${opts.sourceProject}" is not running. Run this while it is still up.`);
  const lost = now.filter((name) => !stack.active.includes(name));
  if (lost.length)
    throw new Error(
      `These services run today but not with the files you passed: ${listed(lost)}. Pass the same files and profiles the host uses.`,
    );
  const running = opts.keepOff.filter((name) => now.includes(name));
  if (running.length)
    throw new Error(`These services run today, so they cannot stay off: ${listed(running)}.`);
  const start = servicesToStart(opts, stack);
  const accepted = new Set([...now, ...dependencies(stack, now), ...opts.newServices]);
  const undecided = start.filter((name) => !accepted.has(name));
  if (undecided.length)
    throw new Error(
      `These services are off today: ${listed(undecided)}. Pass --keep-off for each one that stays off, or --new-service for one that must start.`,
    );
  return start;
}

/** Files and folders the services mount but the host does not have. Docker makes some as empty folders. */
export function missingSources(stack, services) {
  const sources = services.flatMap((name) => {
    const { volumes = [], secrets = [] } = stack.services[name];
    return [
      ...volumes.filter(({ type }) => type === "bind").map(({ source }) => source),
      ...secrets.flatMap(({ source }) => stack.secrets[source]?.file ?? []),
    ];
  });
  return [...new Set(sources)].filter((source) => !statSync(source, { throwIfNoEntry: false }));
}

function start(stack, services, extra = []) {
  console.log(`Starting "${stack.project}" and waiting until it is healthy: ${listed(services)}`);
  const off = Object.keys(stack.services).filter((name) => !services.includes(name));
  if (off.length) console.log(`Staying off: ${listed(off)}`);
  const up = ["up", "-d", "--no-build", "--pull", "never", "--wait"];
  runDocker([...stack.base, ...extra, ...up, ...services]);
}

/** Starts the services with their real ports. This is what makes the site reachable. */
export const startOpen = (stack, services = stack.active) => start(stack, services);

/**
 * Starts the services with every published port moved to a random port on 127.0.0.1, and without
 * optional profiles, which can hold a tunnel. The site can be tested but not reached.
 */
export function startClosed(stack, chosen = stack.active) {
  const services = chosen.filter((name) => !stack.services[name].profiles?.length);
  const published = services.filter((name) => stack.services[name].ports?.length);
  const dir = mkdtempSync(path.join(tmpdir(), "secondfire-cutover-"));
  try {
    const file = path.join(dir, "closed.yml");
    const blocks = published.map((name) => {
      const ports = stack.services[name].ports.map(
        ({ target, protocol }) => `      - "127.0.0.1::${target}/${protocol}"\n`,
      );
      return `  ${name}:\n    ports: !override\n${ports.join("")}`;
    });
    if (published.length) writeFileSync(file, `services:\n${blocks.join("")}`);
    start(stack, services, published.length ? ["-f", file] : []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const { name, service, ports } of containers([`label=${PROJECT_LABEL}=${stack.project}`]))
    if (published.includes(service)) console.log(`For tests only: ${name} ${ports}`);
}

/**
 * What was started closed: the services that keep running, the images of the version, and the
 * front door. Opening requires all of it, so only what was started closed goes live.
 */
export function closedState(stack, services, door) {
  const once = Object.values(stack.services).flatMap(({ depends_on: needs = {} }) =>
    Object.keys(needs).filter((name) => needs[name].condition === "service_completed_successfully"),
  );
  const up = containers([`label=${PROJECT_LABEL}=${stack.project}`]).map(({ service }) => service);
  return {
    running: services.filter((name) => up.includes(name) && !once.includes(name)),
    images: imagesOf(stack, services),
    door: door?.project,
  };
}

const imagesOf = (stack, services) =>
  Object.fromEntries(services.map((name) => [name, stack.services[name].image ?? ""]));

/** Refuses to open what was not started closed by the last step. `repeat` is that step. */
export function requireTested({ tested, phase }, stack, door, repeat) {
  if (!tested) throw new Error(`Nothing was started closed. Run ${repeat}.`);
  const other = Object.entries(imagesOf(stack, Object.keys(tested.images))).filter(
    ([name, image]) => image !== tested.images[name],
  );
  if (other.length)
    throw new Error(
      `The files you passed are of another version than the one that was started closed: ${listed(other.map(([name]) => name))}. Pass the files of that version, or run ${repeat}.`,
    );
  if (tested.door !== door?.project)
    throw new Error(
      tested.door
        ? "Pass --front-door-file: the front door was started with this version."
        : `The front door was not started closed. Run ${repeat}.`,
    );
  // An interrupted opening may have left some of them down: repeating it starts them.
  if (UNFINISHED[phase]) return;
  const up = (project) => containers([`label=${PROJECT_LABEL}=${project}`]);
  const services = up(stack.project).map(({ service }) => service);
  const down = tested.running.filter((name) => !services.includes(name));
  if (door && !up(door.project).length) down.push("the front door");
  if (down.length)
    throw new Error(`Not running any more: ${listed(down)}. Run ${repeat}, then test again.`);
}

/** Stops and removes the containers of a project. Volumes stay. */
export function stopProject(stack) {
  runDocker([...stack.base, "--profile", "*", "down", "--remove-orphans"]);
}

// Containers

export const PROJECT_LABEL = "com.docker.compose.project";
const SERVICE_LABEL = "com.docker.compose.service";
const VOLUME_LABEL = "com.docker.compose.volume";

export function containers(filters, all = false) {
  const format = `{{.ID}}\t{{.Names}}\t{{.Label "${PROJECT_LABEL}"}}\t{{.Label "${SERVICE_LABEL}"}}\t{{.Ports}}`;
  return lines(
    runDocker([
      "ps",
      ...(all ? ["-a"] : []),
      ...filters.flatMap((filter) => ["--filter", filter]),
      ...["--no-trunc", "--format", format],
    ]),
  ).map((line) => {
    const [id, name, project, service, ports] = line.split("\t");
    return { id, name, project, service, ports };
  });
}

export function assertStopped(project) {
  const running = containers([`label=${PROJECT_LABEL}=${project}`]).map(({ name }) => name);
  if (running.length)
    throw new Error(`Project "${project}" still has running containers: ${running.join(", ")}`);
}

/**
 * Bot computers of this installation: Compose does not know them, so "down" leaves them running
 * on the volume. Stopped ones count too, because Pilot starts a computer it stopped as it is,
 * on the volume it already has.
 */
export function botComputers(volumes) {
  const found = volumes.flatMap((volume) =>
    containers(["label=rakazo.botId", `volume=${volume}`], true),
  );
  return [...new Map(found.map((container) => [container.id, container])).values()];
}

/** Removes the containers only: files stay in the volume, and the app creates them again. */
export function removeComputers(computers) {
  for (const { id, name } of computers) {
    runDocker(["rm", "-f", id]);
    console.log(`Removed the container of bot computer ${name}. Its files stay in the volume.`);
  }
}

// What the app writes when it loses a container. Without it, a computer that Pilot's Stop ever
// turned off could never start again: the app waits for that same container, even after Restart.
// Row security is off so that a role it applies to gets an error, not an update that skips rows.
const FORGET = `DO $$ BEGIN
  SET LOCAL row_security = off;
  IF to_regclass('public.secondfire_pilot_burned_starts') IS NOT NULL THEN
    UPDATE public.computers c SET
      state = CASE WHEN c.state = 'quarantined' THEN c.state ELSE 'stopped' END,
      "providerRef" = NULL, "runningSince" = NULL, "awakeUntil" = NULL, "lastForegroundAt" = NULL,
      "controlHolder" = 'none', "controlLeaseId" = NULL, "controlLeaseExpiresAt" = NULL,
      "controlBotId" = NULL, "controlUserId" = NULL
    FROM public.secondfire_pilot_burned_starts b
    WHERE b.computer_id = c.id AND b.computer->>'id' = c."providerRef";
  END IF;
END $$;`;

/** Lets the app create again the containers that were removed. The project must be running. */
export function forgetComputers(stack) {
  const { POSTGRES_USER: user = "postgres", POSTGRES_DB: db = user } =
    stack.services.postgres.environment;
  const psql = ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db];
  const result = docker([...stack.base, "exec", "-T", "postgres", ...psql], FORGET);
  if (result.status !== 0)
    throw new Error(`The database did not forget the removed computers: ${result.stderr.trim()}`);
}

export function assertUnused(volumes, except = []) {
  const ignored = new Set(except.map(({ id }) => id));
  for (const volume of volumes)
    for (const { id, name } of containers([`volume=${volume}`]))
      if (!ignored.has(id))
        throw new Error(`Container ${name} is running and uses volume ${volume}. Stop it first.`);
}

// Volumes

export const listVolumes = (...filters) =>
  lines(
    runDocker([
      ...["volume", "ls", "--format", "{{.Name}}"],
      ...filters.flatMap((filter) => ["--filter", filter]),
    ]),
  );

const createdAt = (volume) => runDocker(["volume", "inspect", "-f", "{{.CreatedAt}}", volume]);

/** Size, whether it holds any file, and whether it holds a PostgreSQL cluster. */
function probe(opts, volumes) {
  if (!volumes.length) return new Map();
  const out = helper(
    opts,
    volumes.map((volume) => `${volume}:/v/${volume}:ro`),
    `cd /v
for v in *; do
  # Files can vanish while the site is still running; the size is an estimate then.
  kb=$( (du -sk -- "$v" 2>/dev/null || true) | cut -f1)
  data=$(find "$v" -mindepth 1 ! -type d -print -quit 2>/dev/null || true)
  db=$(find "$v" -maxdepth 5 -path '*/global/pg_control' -print -quit 2>/dev/null || true)
  echo "$v $kb \${data:+data}. \${db:+db}."
done`,
  );
  return new Map(
    lines(out).map((line) => {
      const [volume, kb, data, db] = line.split(" ");
      return [volume, { kb: Number(kb), data: data === "data.", database: db === "db." }];
    }),
  );
}

/**
 * Fingerprint of a volume: type, mode, owner, time, name and link target of every entry, root
 * included, and the SHA-256 of every file. Entries end with NUL, so no name can hide another.
 * Sockets are left out: they only exist while a program runs. The sum is printed with %.0f,
 * because %d stops at 2 GiB in the awk of Debian 12 and older, which --helper-image can name.
 */
export function fingerprint(opts, volume) {
  const out = helper(
    opts,
    [`${volume}:/vol:ro`],
    `cd /vol
digest=$({
  find . ! -type s -printf '%y %m %U %G %T@ %p -> %l\\0' | LC_ALL=C sort -z
  find . -type f -print0 | LC_ALL=C sort -z | xargs -0r sha256sum -z --
} | sha256sum | cut -d' ' -f1)
echo "$(find . -type f -printf x | wc -c) $(find . -type f -printf '%s\\n' | awk '{s+=$1} END {printf "%.0f", s}') $digest"`,
  );
  const match = /^(\d+) (\d+) ([0-9a-f]{64})\n$/.exec(out);
  if (!match) throw new Error(`Cannot read volume ${volume}.`);
  return { files: Number(match[1]), bytes: Number(match[2]), digest: match[3] };
}

/** Replaces the contents of a volume with those of another, mounted read-only, and compares. */
function copyVolume(opts, from, to) {
  console.log(`Copying ${from} to ${to}...`);
  helper(
    opts,
    [`${from}:/src:ro`, `${to}:/dst`],
    `find /dst -mindepth 1 -delete
tar -C /src --format=posix --sparse --numeric-owner -cf - . | tar -C /dst --numeric-owner -xpf -`,
  );
  const source = fingerprint(opts, from);
  const copy = fingerprint(opts, to);
  if (source.digest !== copy.digest)
    throw new Error(`The copy of ${from} in ${to} is not identical. ${from} was not changed.`);
  console.log(`Identical: ${copy.files} files, ${copy.bytes} bytes.`);
  return copy;
}

function createVolume(name, labels) {
  runDocker(["volume", "create", ...labels.flatMap((label) => ["--label", label]), name]);
}

// Record: { source, phase, unfinished, opened, volumes, setAside, door, keepOff, tested }

/** Phases of a script that began and did not finish, with the command that finishes the work. */
const UNFINISHED = {
  stopping: "cutover-stop.mjs --apply",
  copying: "cutover-copy-volumes.mjs --apply",
  starting: "cutover-switch.mjs --apply",
  returning: "cutover-rollback.mjs --mode before-reopen --apply",
  restarting: "cutover-rollback.mjs --mode after-reopen --apply",
  opening: "cutover-open.mjs --apply",
  reopening: "cutover-open.mjs --apply",
};
// Finished phases: stopped (the previous project is down), copied, started (the new project runs,
// closed), open, returned (the previous project runs, closed) and reopened (it is open).

/** The previous project started again, so an earlier copy is out of date. */
export const wentBack = (record) =>
  ["returning", "returned", "reopening", "reopened"].includes(record?.phase);

/** Refuses a step when an earlier one did not finish. A script can always finish its own. */
export function requireFinished(record, ...own) {
  const command = UNFINISHED[record?.phase];
  if (command && !own.includes(record.phase))
    throw new Error(`An earlier command did not finish. Repeat ${command}.`);
}

/** What the record says began and is not finished, for the last line of a script that fails. */
let begun;

const recordVolume = (project) => `${project}-cutover`;

/** The record of a project. The one of the target must be about the source passed here. */
export function readRecord(opts, project = opts.targetProject) {
  if (!listVolumes().includes(recordVolume(project))) return undefined;
  const mount = `${recordVolume(project)}:/record:ro`;
  const text = helper(opts, [mount], "cat /record/record.json 2>/dev/null || true");
  if (!text) return undefined;
  const record = JSON.parse(text);
  if (project === opts.targetProject && record.source !== opts.sourceProject)
    throw new Error(
      `The cutover to "${project}" started from "${record.source}", not from "${opts.sourceProject}".`,
    );
  return record;
}

export const newRecord = (opts) => ({
  source: opts.sourceProject,
  opened: false,
  volumes: [],
  setAside: [],
});

/** `command` is the one to repeat when the script that writes this does not reach its end. */
export function writeRecord(opts, record, command = UNFINISHED[record.phase]) {
  const name = recordVolume(opts.targetProject);
  createVolume(name, []);
  helper(
    opts,
    [`${name}:/record`],
    "cat > /record/next.json && sync /record/next.json && mv /record/next.json /record/record.json",
    `${JSON.stringify(record, null, 2)}\n`,
  );
  begun = command;
}

/** The record of a finished copy of every volume, or a refusal. */
export function requireCopied(opts, record) {
  if (!record || record.phase === "stopped")
    throw new Error(
      `There is no finished copy for "${opts.targetProject}". Run cutover-copy-volumes.mjs --apply.`,
    );
  requireFinished(record, "starting", "restarting", "opening");
  if (wentBack(record))
    throw new Error(
      `The previous project "${record.source}" was started again after the copy, so the copy is out of date. Run cutover-stop.mjs --apply, then cutover-copy-volumes.mjs --apply.`,
    );
  const existing = listVolumes();
  const { volumes } = loadStack(opts.composeFiles, opts.envFile, opts.sourceProject);
  const copied = (record.volumes ?? []).map(({ source }) => source);
  const lost = Object.values(volumes).filter(
    ({ name }) => existing.includes(name) && !copied.includes(name),
  );
  if (!copied.length || lost.length)
    throw new Error(
      `The record of the copy is incomplete: ${lost.map(({ name }) => name).join(", ") || "it lists no volume"}. Nothing was started.`,
    );
  for (const { target, createdAt: at } of record.volumes)
    if (!existing.includes(target) || createdAt(target) !== at)
      throw new Error(`Volume ${target} is not the one that was copied and verified.`);
  return record;
}

// Copy

/** Checks everything a copy needs, without changing anything. The preflight runs it too. */
export function planCopy(opts, source, target, record, minFreeGb = 3) {
  if (record?.opened)
    throw new Error(
      `The site was already opened on "${opts.targetProject}", so its volumes hold the newest data. Copying again would hide it.`,
    );
  if (readRecord(opts, opts.sourceProject))
    throw new Error(`"${opts.sourceProject}" is the target of a cutover. Are the names swapped?`);

  const existing = listVolumes();
  const pairs = [];
  for (const [key, { name }] of Object.entries(source.volumes)) {
    const to = target.volumes[key]?.name;
    if (!to || to === name) throw new Error(`Volume "${key}" does not belong to one project only.`);
    if (existing.includes(name)) pairs.push({ key, source: name, target: to });
    else console.log(`Note: ${name} does not exist, so there is nothing to copy for "${key}".`);
  }
  const known = pairs.map((pair) => pair.source);
  const labelled = listVolumes(`label=${PROJECT_LABEL}=${opts.sourceProject}`);
  const forgotten = labelled.filter((name) => !known.includes(name));
  if (forgotten.length)
    throw new Error(
      `These volumes of "${opts.sourceProject}" are not in the Compose files you passed: ${forgotten.join(", ")}. Pass the same files the host uses.`,
    );
  for (const name of existing)
    if (name.startsWith(`${opts.sourceProject}_`) && !known.includes(name))
      console.log(`Note: ${name} is not a Compose volume and is left alone.`);

  const sizes = probe(opts, [
    ...known,
    ...pairs.map((pair) => pair.target).filter((name) => existing.includes(name)),
  ]);
  if (!known.some((name) => sizes.get(name).database))
    throw new Error(`No volume of "${opts.sourceProject}" holds a PostgreSQL database.`);
  // An unfinished copy is ours to overwrite: what was there before is already set aside.
  const filled = record?.unfinished ? [] : pairs.filter((pair) => sizes.get(pair.target)?.data);
  // A rollback before any copy leaves a record without volumes, which explains no data.
  if (filled.length && !record?.volumes?.length)
    throw new Error(
      `These volumes already hold data that no cutover put there: ${filled.map((pair) => pair.target).join(", ")}. Find out what they are first.`,
    );

  const sum = (names) => names.reduce((total, name) => total + (sizes.get(name)?.kb ?? 0), 0);
  const aside = sum(filled.map((pair) => pair.target));
  const growth = sum(known) - sum(pairs.map((pair) => pair.target));
  const needGb = (aside + Math.max(0, growth)) / 1024 ** 2 + Number(minFreeGb);
  // Read inside a container, so it is the disk Docker uses.
  const freeGb = Number(helper(opts, [], "df -Pk / | awk 'NR==2 {print $4}'")) / 1024 ** 2;
  console.log(`Docker disk: ${freeGb.toFixed(1)} GB free, ${needGb.toFixed(1)} GB needed.`);
  if (!(freeGb >= needGb)) throw new Error("Not enough free space on the Docker disk.");
  return { pairs, filled, computers: botComputers(known) };
}

export function copyAll(opts, { pairs, filled }, record) {
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const setAside = [...(record?.setAside ?? [])];
  writeRecord(opts, { ...record, phase: "copying" });
  for (const { key, target } of filled) {
    const volume = `${opts.targetProject}-aside-${key}-${stamp}`;
    // Docker would reuse it without a word, and the copy would replace what it holds.
    if (listVolumes().includes(volume))
      throw new Error(`Volume ${volume} already exists and was left alone. Repeat the command.`);
    createVolume(volume, []);
    setAside.push({ volume, of: target, ...copyVolume(opts, target, volume) });
  }
  const next = { ...record, setAside };
  writeRecord(opts, { ...next, phase: "copying", unfinished: true, volumes: [] });
  const volumes = pairs.map(({ key, source, target }) => {
    createVolume(target, [`${PROJECT_LABEL}=${opts.targetProject}`, `${VOLUME_LABEL}=${key}`]);
    const copy = copyVolume(opts, source, target);
    return { key, source, target, createdAt: createdAt(target), ...copy };
  });
  writeRecord(opts, { ...next, phase: "copied", unfinished: false, volumes });
  return setAside;
}

export const hasDatabase = (opts, volumes) =>
  [...probe(opts, volumes).values()].some(({ database }) => database);

// Environment file

/** Key names only: values are never returned. A name written twice stops here. */
export function envKeys(file) {
  const keys = new Map();
  const twice = new Set();
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?(\w+)\s*=\s*(.*)$/.exec(raw);
    if (!match) continue;
    if (keys.has(match[1])) twice.add(match[1]);
    keys.set(match[1], !["", '""', "''"].includes(match[2].trim()));
  }
  if (twice.size)
    throw new Error(`Written twice in the environment file: ${listed([...twice])}. Keep one.`);
  return keys;
}
