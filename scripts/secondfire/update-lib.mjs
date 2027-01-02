// Shared helpers for an ordinary update of an install that keeps its project name and its volumes.
//
// Nothing is copied but the database and the settings, so three rules hold:
// - The version in use can always start again on the same database. update-check.mjs proves it on
//   a trial copy before the site closes, and nothing starts without that proof.
// - One command gets out of every trouble: update-return.mjs --apply. Progress is written in the
//   Docker volume "<project>-cutover", next to the record of the move, before every change.
// - No database is ever deleted, except the trial ones that these scripts made themselves.
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, statfsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  checkServices,
  containers,
  contents,
  duration,
  helper,
  imageExists,
  lines,
  listed,
  listVolumes,
  loadStack,
  missingSources,
  PROJECT_LABEL,
  readState,
  recordVolume,
  runDocker,
  runScript,
  servicesToStart,
  startOpen,
  writeState,
} from "./cutover-lib.mjs";
import {
  databaseInUse,
  environmentsInUse,
  query,
  requireDatabase,
  requireOwner,
} from "./cutover-lib-database.mjs";
import { loadFrontDoor, readFrontDoor } from "./cutover-lib-door.mjs";
import { requireStore } from "./cutover-lib-files.mjs";
import { migrationsOfImage } from "./cutover-lib-version.mjs";
import { RestrictedCreditsError, requireNoRestrictedCredits } from "./update/credit-guard.mjs";
import { requireIngress, resetIngress } from "./update/return-ingress.mjs";
import { judge, plain, restoreBackup, unfinished, waitingOn } from "./update-lib-database.mjs";
import { lock } from "./update-lib-lock.mjs";

const GB = 1024 ** 3;
export const LIST = "RAKAZO_DEPLOYED_MIGRATIONS";
export const RETURN = "update-return.mjs --apply";
/** The database on which cutover-check-backup.mjs restores a backup. */
const BACKUP_TRIAL = "restore_trial";

const HELP = `
  --expect-docker <name>      Name of the Docker host, as "docker info" prints it (required)
  --project <name>            Compose project of the install (default: secondfire)
  --backups <folder>          Folder for the backups, mode 0700 (required)
  --keep-off <service>        Service that is off today and must stay off (repeatable)
  --new-service <service>     Service that is off today and must start (repeatable)
  --helper-image <image>      Local image with bash and find (default: debian:trixie-slim)
  --min-free-gb <n>           Space to leave free (default: 3)
  --in-use, --next            Before the settings of the version in use, and of the one to install:
    --env-file <path>           Compose environment file (required)
    -f <path>                   Compose file, repeated in the order the host uses (required)
    --front-door-file <path>    Compose file of the front door (repeatable)
  -h, --help                  Show this help`;
const SHARED = {
  "--expect-docker": "expectDocker",
  "--project": "project",
  "--backups": "backups",
  "--keep-off": "keepOff",
  "--new-service": "newServices",
  "--helper-image": "helperImage",
  "--min-free-gb": "minFreeGb",
};
const SIDE = {
  "--env-file": "envFile",
  "-f": "composeFiles",
  "--front-door-file": "frontDoorFiles",
};
const FLAGS = {
  "--apply": "apply",
  "--end-previous-return": "endPreviousReturn",
  "--accept-no-return": "acceptNoReturn",
  "--accept-changed-files": "acceptChangedFiles",
  "--from-backup": "fromBackup",
};

export function parseUpdate(argv, flags) {
  const side = () => ({ envFile: "", composeFiles: [], frontDoorFiles: [] });
  const sides = { "--in-use": side(), "--next": side() };
  const opts = {
    ...{ expectDocker: "", project: "secondfire", backups: "", keepOff: [], newServices: [] },
    ...{ helperImage: "debian:trixie-slim", minFreeGb: "3", ...flags },
  };
  let current;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") return { help: true };
    if (sides[arg]) {
      current = sides[arg];
      continue;
    }
    if (FLAGS[arg] in flags) {
      opts[FLAGS[arg]] = true;
      continue;
    }
    const [target, name] = SIDE[arg] ? [current, SIDE[arg]] : [opts, SHARED[arg]];
    if (!name) throw new Error(`Unknown option: ${arg}`);
    if (!target) throw new Error(`Write --in-use or --next before ${arg}.`);
    i += 1;
    if (!argv[i] || argv[i].startsWith("--")) throw new Error(`Missing value for ${arg}`);
    if (Array.isArray(target[name])) target[name].push(argv[i]);
    else target[name] = argv[i];
  }
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(opts.project))
    throw new Error(`Invalid Compose project name: "${opts.project}"`);
  if (!opts.expectDocker) throw new Error("Pass --expect-docker <name>. Nothing was changed.");
  if (!(Number(opts.minFreeGb) >= 0)) throw new Error("--min-free-gb needs a number.");
  for (const [name, { envFile, composeFiles }] of Object.entries(sides))
    if (!envFile || !composeFiles.length)
      throw new Error(
        `After ${name}, pass --env-file <path> and the Compose files with -f <path>.`,
      );
  // The helpers of the move ask for two projects. Here both are the same one.
  const shared = { sourceProject: opts.project, targetProject: opts.project, previousDoor: "" };
  return {
    ...opts,
    inUse: { ...opts, ...shared, ...sides["--in-use"] },
    next: { ...opts, ...shared, ...sides["--next"] },
  };
}

/** Runs one of the scripts. Ctrl+C stops the command that is running, not the way back after it. */
export const runUpdate = ({ about, flags = {}, extraHelp, main }) =>
  runScript({
    ...{ about, options: flags, extraHelp, parse: parseUpdate, help: HELP },
    async main(opts) {
      for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => {});
      // When the connection drops there is nobody to write to, and the work must still end.
      for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {});
      // The list belongs in the environment file, where every later start finds it. One that is
      // left in the shell would hide that it is missing there.
      delete process.env[LIST];
      const release = opts.apply ? await lock(opts) : undefined;
      try {
        await main(opts);
      } finally {
        await release?.();
      }
    },
  });

/** Runs a part of the work and says how long it took. */
export function timed(text, work) {
  const started = Date.now();
  const result = work();
  console.log(`- ${text}: ${duration((Date.now() - started) / 1000)}`);
  return result;
}

// What was done, in "<project>-cutover": "update-check" is the last proof, "update" the last update.
// update: { phase, opened, closedAt, savedAt, from, to, applied, held, needs, accepted, database, folder,
//           backup, tested, touched, fromBackup, restored, images, settings, earlier }
// "earlier" is the update before, when it was still open: once the last one is undone, that one can
// be undone too. Records of older scripts have neither "images" nor "earlier".

const UNFINISHED = ["closing", "migrating", "starting", "opening", "returning"];

const read = (opts, name) =>
  listVolumes().includes(recordVolume(opts.project)) ? readState(opts.next, name) : undefined;
export const readCheck = (opts) => read(opts, "update-check");
export const readUpdate = (opts) => read(opts, "update");
export const writeCheck = (opts, check) => writeState(opts.next, "update-check", check);
export const writeUpdate = (opts, state) =>
  writeState(opts.next, "update", state, UNFINISHED.includes(state.phase) ? RETURN : undefined);

/** The update that a return would undo now: the last one, or the one before when it was undone. */
export const updateToUndo = (last) => (last?.phase === "returned" ? last.earlier : last);

/** What a new update from this image must remember of the one that brought the image. */
export function earlierUpdate(last, from) {
  const update = updateToUndo(last);
  // Only one step: every record holds the shape of a whole database.
  return update?.phase === "open" && update.to === from
    ? { ...update, earlier: undefined }
    : undefined;
}

/** Refuses to begin over an update that was left halfway, or that waits closed for its test. */
export function requireNoUpdate(update) {
  if (UNFINISHED.includes(update?.phase))
    throw new Error(`An earlier update did not finish. Run ${RETURN} first.`);
  if (update?.phase === "started")
    throw new Error(
      `An update is waiting for its test, with the site closed. Run update-open.mjs --apply, or ${RETURN}.`,
    );
}

// The two versions

const idOf = (image) => runDocker(["image", "inspect", "-f", "{{.Id}}", image]);
const only = (names, stack) => names.filter((name) => stack.services[name]);

export function loadSides({ project, inUse, next }) {
  const load = ({ composeFiles, envFile }) => loadStack(composeFiles, envFile, project);
  return { inUse: load(inUse), next: load(next) };
}

// Do not save resolved Compose values in the record. The guide restores messaging and
// ingress on the new side before opening. Compose can list active services in any order.
export function pairSettings(opts, stacks, doors) {
  const digest = createHash("sha256");
  for (const side of ["inUse", "next"]) {
    digest.update(
      JSON.stringify([stacks[side], doors[side]], (key, value) => {
        if (side === "next" && ["MESSAGING_ENABLED", "INGRESS_PROVIDER"].includes(key)) return;
        if (key === "active" && Array.isArray(value)) return value.toSorted();
        return value;
      }),
    );
  }
  return digest.update(JSON.stringify(opts.keepOff)).digest("hex");
}

/** Settings that open what is already saved. A changed one is named, never printed. */
const ENCRYPTION_KEY = /^(ENCRYPTION_|CONTENT_ENCRYPTION$|MASTER_KEY)/;

/** One hash per side, service and key. The value is not stored. */
function rowsOf(side, stack, door) {
  const services = { ...(stack?.services ?? {}), ...(door?.services ?? {}) };
  const rows = [];
  for (const [where, service] of Object.entries(services))
    for (const key of Object.keys(service?.environment ?? {}).sort()) {
      const hash = createHash("sha256")
        .update(String(service.environment[key] ?? ""))
        .digest("hex");
      rows.push(`${side}\t${where}\t${key}\t${hash}`);
    }
  return rows;
}

/** Hashes of the resolved settings on both sides, safe to keep in the update record. */
export function settingPrints(stacks, doors) {
  return [
    ...rowsOf("inUse", stacks.inUse, doors.inUse),
    ...rowsOf("next", stacks.next, doors.next),
  ];
}

const SIDE_NAME = { next: "the new version", inUse: "the version in use" };
const SETTING_WARNING =
  "Warning: a setting changed after the update. The first return uses the images and continues.";

/**
 * Names each setting whose hash changed, and which side it changed on.
 * An encryption key is called out. The value is never included. Without the
 * saved hashes, the warning stays generic.
 */
export function settingChangeLines(saved, current) {
  if (!saved?.length || !current?.length) return [SETTING_WARNING];
  const index = (rows) => {
    const map = new Map();
    for (const row of rows) {
      const [side, where, key, hash] = row.split("\t");
      if (hash) map.set(`${side}\t${where}\t${key}`, hash);
    }
    return map;
  };
  const before = index(saved);
  const after = index(current);
  const seen = new Set();
  const lines = [];
  for (const id of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    if (before.get(id) === after.get(id)) continue;
    const [side, , key] = id.split("\t");
    const mark = `${side}\t${key}`;
    if (seen.has(mark)) continue;
    seen.add(mark);
    const where = SIDE_NAME[side] ?? side;
    const kind = ENCRYPTION_KEY.test(key) ? " It is an encryption key." : "";
    lines.push(
      `Warning: ${key} changed on ${where}.${kind} The first return uses the images and continues.`,
    );
  }
  return lines.length ? lines : [SETTING_WARNING];
}

/**
 * Refuse the wrong pair before touching the record, even on a dry run.
 * The first return, and one left halfway, needs the two images. A setting that
 * changed after the update is a warning and does not stop the return. A return
 * that already happened still needs the settings digest, so the earlier pair
 * stays distinct.
 */
export function requirePair(opts, last) {
  const update = updateToUndo(last);
  const stacks = loadSides(opts);
  const doors = {
    inUse: readFrontDoor(opts.inUse),
    next: readFrontDoor(opts.next),
  };
  const imagesMatch =
    idOf(stacks.inUse.services.migrate.image) === update.from &&
    idOf(stacks.next.services.migrate.image) === update.to;
  const settings = pairSettings(opts, stacks, doors);
  const settingsDiffer = Boolean(update.settings) && update.settings !== settings;
  if (imagesMatch && (!settingsDiffer || update === last)) {
    if (settingsDiffer)
      for (const line of settingChangeLines(update.settingPrints, settingPrints(stacks, doors)))
        console.log(line);
    return;
  }
  const { from, to } = update.images ?? update;
  const undone = update === last ? "" : "The last update was already undone. ";
  throw new Error(
    `${undone}The update to go back from went from "${from}" to "${to}". Pass the original settings of both versions. Nothing was changed.`,
  );
}

/** The services of the version in use that must run again after a return. */
export const servicesInUse = ({ inUse }, stack) =>
  servicesToStart({ ...inUse, keepOff: only(inUse.keepOff, stack), newServices: [] }, stack);

/** What a volume is for: a version that mounts it elsewhere would not find what is in it. */
const mountsOf = (stack, services) =>
  services.flatMap((service) =>
    (stack.services[service]?.volumes ?? [])
      .filter(({ type }) => type === "volume")
      .map(({ source, target, volume }) =>
        [service, stack.volumes[source]?.name ?? source, target, volume?.subpath ?? ""].join(" "),
      ),
  );

/** Settings that open what is already saved. With another value nobody could read it again. */
const KEYS = /^(ENCRYPTION_|MASTER_KEY|BETTER_AUTH_SECRET$|SECRET_STORE$|CONTENT_ENCRYPTION$)/;

/**
 * The migrations that the new environment file says are deployed. It must hold all those of the
 * version in use: without that list, the second start of the new version removes what the other
 * one still reads. It may leave out only some that `waiting` returns, which held them back and
 * never ran them. Those are `held`, and go on waiting.
 */
export function requireList({ envFile }, stack, image, waiting, name = image) {
  const all = [...migrationsOfImage(image).keys()].sort();
  const known = (stack.services.migrate.environment?.[LIST] ?? "").split(",").sort();
  const held = all.filter((migration) => !known.includes(migration));
  const kept = all.filter((migration) => !held.includes(migration));
  const allowed = held.length ? waiting() : [];
  if (known.join() !== kept.join() || held.some((migration) => !allowed.includes(migration)))
    throw new Error(
      `${LIST} in ${envFile} is not the list of the version in use, "${name}". Without it, migrate removes at its second start what that version still reads. Write the list again.`,
    );
  return { known, held };
}

/**
 * Checks everything that can be known while the site is open, without changing anything. Returns
 * what the next steps need.
 */
export function inspect(opts) {
  const { project, inUse: old, next } = opts;
  if (!statSync(opts.backups, { throwIfNoEntry: false })?.isDirectory())
    throw new Error("Pass --backups <folder>, a folder that exists.");
  if (!imageExists(opts.helperImage))
    throw new Error(`Image ${opts.helperImage} is missing. Run "docker pull ${opts.helperImage}".`);
  const stacks = loadSides(opts);
  const services = checkServices(next, stacks.next);
  const before = checkServices(
    { ...old, keepOff: only(old.keepOff, stacks.inUse), newServices: [] },
    stacks.inUse,
  );
  const doors = {
    inUse: loadFrontDoor(old, stacks.inUse),
    next: loadFrontDoor(next, stacks.next),
  };
  if (Boolean(doors.inUse) !== Boolean(doors.next) || doors.inUse?.project !== doors.next?.project)
    throw new Error("Pass --front-door-file for both versions, of the same front door.");
  if (!doors.next)
    console.log("Note: no front door was passed, so it is neither closed nor opened.");

  const absent = [
    ...before.map((name) => stacks.inUse.services[name].image),
    ...services.map((name) => stacks.next.services[name].image),
    ...Object.values(doors).flatMap((door) =>
      Object.values(door?.services ?? {}).map(({ image }) => image),
    ),
  ].filter((image) => image && !imageExists(image));
  if (absent.length)
    throw new Error(`Images missing on this host: ${listed([...new Set(absent)])}`);
  for (const [stack, names] of [
    [stacks.inUse, before],
    [stacks.next, services],
  ]) {
    const missing = missingSources(stack, names);
    if (missing.length)
      throw new Error(`Missing on this host, but the services mount them: ${listed(missing)}`);
  }

  // The way back starts the files of --in-use, so they must be those of what runs now.
  const other = containers([
    `label=${PROJECT_LABEL}=${project}`,
    "label=com.docker.compose.oneoff=False",
  ]).filter(
    ({ id, service }) =>
      runDocker(["inspect", "-f", "{{.Image}}", id]) !==
      idOf(stacks.inUse.services[service]?.image),
  );
  if (other.length)
    throw new Error(
      `The files after --in-use are not those of the version in use: another image runs in ${listed(other.map(({ name }) => name))}.`,
    );

  const lost = mountsOf(stacks.inUse, before).filter(
    (mount) => !mountsOf(stacks.next, services).includes(mount),
  );
  if (lost.length)
    throw new Error(
      `The new version mounts these volumes in another way (service, volume, folder): ${listed(lost)}. This procedure does not move files.`,
    );
  if (JSON.stringify(stacks.inUse.networks) !== JSON.stringify(stacks.next.networks))
    throw new Error(
      "The new version changes the networks, and Docker must make them again. This procedure does not do it.",
    );
  const postgres = [stacks.inUse, stacks.next].map(({ services: all }) => all.postgres.image);
  // Even a minor downgrade can leave pg_dump unable to copy the migrated schema.
  if (postgres[0] !== postgres[1] && idOf(postgres[0]) !== idOf(postgres[1]))
    throw new Error(
      "The new version brings PostgreSQL in a different image. Set POSTGRES_IMAGE to the image in use until the return window closes. Update PostgreSQL separately.",
    );

  const database = databaseInUse(project);
  for (const stack of [stacks.inUse, stacks.next]) requireDatabase(stack, database);
  requireOwner(database);
  const environments = environmentsInUse(project);
  requireStore(stacks.next, environments);
  const changed = new Set();
  for (const environment of environments)
    for (const service of ["api", "worker"]) {
      const wanted = stacks.next.services[service].environment ?? {};
      for (const key of ["DATABASE_URL", ...Object.keys(environment).filter((k) => KEYS.test(k))])
        if (key in (stacks.inUse.services[service].environment ?? {}))
          if (plain(wanted[key]) !== (environment[key] ?? "")) changed.add(key);
    }
  const address = "DATABASE_MIGRATION_URL";
  const [ownerNow, ownerNext] = [stacks.inUse, stacks.next].map(
    (stack) => stack.services.migrate.environment?.[address],
  );
  if (ownerNow !== ownerNext) changed.add(address);
  if (changed.size)
    throw new Error(
      `These settings must keep their value, or the data cannot be read: ${listed([...changed])}.`,
    );

  const images = {
    from: stacks.inUse.services.migrate.image,
    to: stacks.next.services.migrate.image,
  };
  const [from, to] = [idOf(images.from), idOf(images.to)];
  const { known, held } = requireList(
    ...[next, stacks.next, from, () => waitingOn(database), images.from],
  );
  // The check of the backup would find it with the site closed. goBack removes only a later one.
  if (query(database, `SELECT 1 FROM pg_database WHERE datname = '${BACKUP_TRIAL}'`).length)
    throw new Error(
      `A database "${BACKUP_TRIAL}" already exists, perhaps from a check that was interrupted. Remove it with dropdb.`,
    );
  const broken = unfinished(database);
  if (broken.length)
    throw new Error(`An earlier migration did not finish: ${listed(broken)}. Ask for help.`);
  return { stacks, services, doors, database, from, to, images, known, held, before };
}

/** Free space for one more database of the same size on the Docker disk, and for the backup. */
export function requireSpace(opts, database, copies) {
  const [bytes] = query(database, "SELECT pg_database_size(current_database())").map(Number);
  const keep = Number(opts.minFreeGb) * GB;
  const docker = Number(helper(opts.next, [], "df -Pk / | awk 'NR==2 {print $4}'")) * 1024;
  const { bavail, bsize } = statfsSync(opts.backups);
  const size = (n) => `${(n / GB).toFixed(1)} GB`;
  console.log(
    `Database: ${size(bytes)}. Free: ${size(docker)} on the Docker disk, ${size(bavail * bsize)} for the backups.`,
  );
  if (docker < bytes * copies + keep || bavail * bsize < bytes + keep)
    throw new Error("Not enough free space.");
}

// Settings

/** Files of one side, resolved, that exist. Secrets stay in the copies. */
function filesOf(side, stack, door) {
  const mounted = [stack, door]
    .filter(Boolean)
    .flatMap((one) => [
      ...Object.values(one.services).flatMap(({ volumes = [] }) =>
        volumes.filter(({ type }) => type === "bind").map(({ source }) => source),
      ),
      ...Object.values(one.secrets).flatMap(({ file }) => file ?? []),
    ]);
  return [
    ...new Set(
      [side.envFile, ...side.composeFiles, ...side.frontDoorFiles, ...mounted].map((name) =>
        path.resolve(name),
      ),
    ),
  ].filter((name) => statSync(name, { throwIfNoEntry: false })?.isFile());
}

/** One protected copy. The directory is 0700 and each file is 0600. */
function writeSide(files, folder) {
  mkdirSync(folder, { mode: 0o700 });
  const saved = files.map((name, index) => {
    const copy = `${String(index + 1).padStart(2, "0")}-${path.basename(name)}`;
    const dest = path.join(folder, copy);
    copyFileSync(name, dest);
    chmodSync(dest, 0o600);
    return `${copy}  ${name}\n`;
  });
  writeFileSync(path.join(folder, "list.txt"), saved.join(""), { mode: 0o600 });
  return files.length;
}

/**
 * Copies the settings of both versions. Without the keys of the version in
 * use, a backup cannot be read. The new version is the sibling folder
 * settings-next, with the same tight permissions.
 */
export function saveSettings(opts, stacks, doors, folder) {
  const inUse = writeSide(filesOf(opts.inUse, stacks.inUse, doors.inUse), folder);
  const next = writeSide(
    filesOf(opts.next, stacks.next, doors.next),
    path.join(path.dirname(folder), "settings-next"),
  );
  console.log(
    `Settings saved: ${inUse} files of the version in use and ${next} files of the new version. They hold secrets.`,
  );
}

// Closing and opening

/**
 * Stops the front door and every service but PostgreSQL. By container and not by file, so that it
 * also stops what an interrupted start left. The computers of the bots go on.
 */
export function closeSite({ project }, door) {
  const running = [
    ...(door ? containers([`label=${PROJECT_LABEL}=${door.project}`]) : []),
    ...containers([`label=${PROJECT_LABEL}=${project}`]).filter(
      ({ service }) => service !== "postgres",
    ),
  ];
  // The front door and the proxy first: from here on nobody comes in while the others finish.
  const first = ({ project: owner, service }) => owner !== project || service === "caddy";
  for (const group of [running.filter(first), running.filter((one) => !first(one))])
    if (group.length) runDocker(["stop", ...group.map(({ id }) => id)]);
}

/** Starts one service of a version by itself, without what it depends on. */
export function up(stack, service, ...more) {
  const args = ["up", "--no-deps", "--no-build", "--pull", "never", ...more, service];
  return runDocker([...stack.base, ...args]);
}

/** The database of an update, in the PostgreSQL container of now: a start can make a new one. */
export function databaseNow({ project }, { name, owner }) {
  const postgres = containers([`label=${PROJECT_LABEL}=${project}`]).find(
    ({ service }) => service === "postgres",
  )?.id;
  return postgres && { name, owner, postgres };
}

const reopenActions = {
  loadFrontDoor,
  requireIngress,
  requireList,
  resetIngress,
  servicesToStart,
  startOpen,
  writeUpdate,
};

/**
 * Opens the new version again. A return that has already closed the site calls this when it must
 * stop. The fourth argument of the list check names what this update held back: a reduced list
 * calls it, and without it the call throws while the site is still closed.
 */
export async function reopenAfterRestrictedCredit(opts, update, stacks, act = reopenActions) {
  const nextDoor = act.loadFrontDoor(opts.next, stacks.next);
  act.requireList(opts.next, stacks.next, update.from, () => update.held ?? []);
  const services = act.servicesToStart(opts.next, stacks.next);
  const ingress = [{ stack: stacks.next, services: services.filter((name) => name === "caddy") }];
  if (nextDoor) ingress.push({ stack: nextDoor, services: nextDoor.active });
  try {
    if (update.phase === "returning") act.resetIngress(ingress);
    act.startOpen(stacks.next, services);
    if (nextDoor) act.startOpen(nextDoor);
    await act.requireIngress(ingress);
  } catch (error) {
    throw new Error(
      `Could not reopen the new version. Fix the problem and repeat ${RETURN}. ${error.message}`,
    );
  }
  act.writeUpdate(opts, { ...update, phase: "open", fromBackup: false });
}

/**
 * Goes back to the version in use before the update, on the same database, and opens the site.
 * Only a database that this version cannot use is replaced with the backup, and never deleted.
 */
export async function goBack(opts, update, { fromBackup = false } = {}) {
  const stacks = loadSides(opts);
  const services = servicesInUse(opts, stacks.inUse);
  const door = loadFrontDoor(opts.inUse, stacks.inUse);
  requireDatabase(stacks.inUse, update.database);
  if (idOf(stacks.inUse.services.migrate.image) !== update.from)
    throw new Error("The image of the version from before has changed.");
  const again = fromBackup || update.fromBackup;
  let state = { ...update, phase: "returning", fromBackup: again };
  writeUpdate(opts, state);
  timed("Close", () => closeSite(opts, readFrontDoor(opts.next)));
  // With its own settings, before the others need it.
  up(stacks.inUse, "postgres", "-d", "--wait");
  const database = databaseNow(opts, update.database);
  if (update.opened) {
    try {
      requireNoRestrictedCredits(database, { from: update.from, fromBackup: again });
    } catch (error) {
      // A credit may have been issued while the services drained after preflight.
      if (error instanceof RestrictedCreditsError && !update.restored)
        await reopenAfterRestrictedCredit(opts, update, stacks);
      throw error;
    }
  }
  if (update.phase === "closing")
    query(
      { ...database, name: "postgres" },
      `DROP DATABASE IF EXISTS ${BACKUP_TRIAL} WITH (FORCE);`,
    );
  const reasons = judge(database, update.needs);
  if (reasons.length || (again && !update.restored)) {
    if (update.opened && !again) throw new Error(tooLate(reasons, update));
    if (!update.backup)
      throw new Error(`There is no backup, and ${listed(reasons)}. Ask for help.`);
    const aside = timed("Restore the backup", () => restoreBackup(database, update.backup));
    console.log(`The database of the new version was set aside as "${aside}".`);
    state = { ...state, restored: true };
    writeUpdate(opts, state);
  }
  // Holds back everything that was not applied before, so going back changes nothing either.
  process.env[LIST] = update.applied.join(",");
  timed("Start the version from before, open", () => {
    startOpen(stacks.inUse, services);
    if (door) startOpen(door);
  });
  const left = judge(database, update.needs);
  if (left.length) throw new Error(`After the return ${listed(left)}.`);
  // A refusal before migrate must leave the previous return available, even after a restart.
  writeUpdate(
    opts,
    state.beforeDrops ?? { ...state, phase: "returned", returnedAt: new Date().toISOString() },
  );
}

export const tooLate = (reasons, { savedAt }) =>
  `The version from before cannot use this database any more: ${listed(reasons)}. Only the backup is left. It holds nothing of what people wrote after ${savedAt}. When the owner accepts that, add --from-backup: the database of today is set aside, not deleted.`;

/** How long the site has been closed. */
export const closedFor = ({ closedAt }) =>
  duration((Date.now() - new Date(closedAt).getTime()) / 1000);

// Files

/** Folders of a volume where the computers of the bots write, whatever the update does. */
const busyFolders = (volume) =>
  containers(["label=rakazo.botId", `volume=${volume}`]).flatMap(({ id }) =>
    JSON.parse(runDocker(["inspect", "-f", "{{json .HostConfig.Mounts}}", id]) || "[]")
      .filter(({ Source }) => Source === volume)
      .map(({ VolumeOptions }) => VolumeOptions?.Subpath ?? ""),
  );

// Filtering the result still descends into a live browser profile. GNU find
// can fail opening a vanished directory even with -ignore_readdir_race.
export function findOutsideHomes(folders) {
  const find = "find . -ignore_readdir_race";
  if (!folders.length) return find;
  const paths = folders.map((folder) => {
    // A literal Docker subpath, first for find's pattern and then for bash.
    const name = folder ? `./${folder}` : ".";
    const pattern = name.replace(/[\\[*?]/g, "\\$&").replaceAll("'", "'\\''");
    return `-path '${pattern}'`;
  });
  return `${find} -type d \\( ${paths.join(" -o ")} \\) -prune -o`;
}

/**
 * What the new version finds: the volumes of the app that hold a file, every name in them, and the
 * time of the host, as the kernel writes it on a file. In an empty volume there is nothing to
 * lose, and Docker gives its root an owner again at every start. The names stay in the record
 * volume, because there can be hundreds of thousands. Call it with the site closed: a file that
 * somebody adds after the list would be taken for one of the new version.
 */
export function filesBefore(opts, stack) {
  const existing = listVolumes();
  const names = ["api", "worker"].flatMap((service) =>
    (stack.services[service].volumes ?? []).flatMap(
      ({ source }) => stack.volumes[source]?.name ?? [],
    ),
  );
  const found = contents(
    opts.next,
    [...new Set(names)].filter((name) => existing.includes(name)),
  );
  const volumes = [...found].filter(([, { data }]) => data).map(([name]) => name);
  const busy = Object.fromEntries(volumes.map((v) => [v, busyFolders(v)]));
  const scans = volumes.map(
    (volume) =>
      `(cd "/files/${volume}" && ${findOutsideHomes(busy[volume])} -print0) | sort -z > "/record/files-${volume}"`,
  );
  const since = helper(
    opts.next,
    [
      `${recordVolume(opts.project)}:/record`,
      ...volumes.map((volume) => `${volume}:/files/${volume}:ro`),
    ],
    `export LC_ALL=C
${scans.join("\n")}
date +%s.%N
sleep 1`,
  ).trim();
  return { volumes, since, busy };
}

/**
 * The files from before that somebody changed, replaced or removed since then. It looks at every
 * name and opens no file. Linux moves the change time at every change, and nothing can set it
 * back. What the computers of the bots use is left out: they go on working.
 */
export function changedFiles(opts, { volumes, since, busy }) {
  return volumes.flatMap((volume) => {
    // One that was turned off or on in the meantime wrote there too.
    const own = [...new Set([...busy[volume], ...busyFolders(volume)])];
    if (own.includes("")) {
      console.log(`Note: a bot computer uses the whole volume ${volume}, so it was not looked at.`);
      return [];
    }
    const out = helper(
      opts.next,
      [`${recordVolume(opts.project)}:/record`, `${volume}:/files:ro`],
      `export LC_ALL=C
before=/record/files-${volume}
own=()
while IFS= read -r folder; do
  own+=("./$folder/")
done
cd /files
${findOutsideHomes(own)} -fprint0 /tmp/now -newerct "@${since}" -print0 |
  sort -z > /tmp/touched
sort -z -o /tmp/now /tmp/now
{
  # 123: a file that was there a moment ago is gone.
  comm -z -12 "$before" /tmp/touched |
    { xargs -0r stat --printf 'changed\\t%F\\t%n\\0' 2> /dev/null || [ $? = 123 ]; }
  comm -z -13 "$before" /tmp/touched | sed -z 's|/[^/]*$||; s|^|filled\\t\\t|' | sort -zu
  comm -z -23 "$before" /tmp/now |
    while IFS= read -r -d '' name; do
      for folder in "\${own[@]}"; do [[ $name/ != "$folder"* ]] || continue 2; done
      printf 'gone\\t\\t%s\\0' "$name"
    done
} > /tmp/found
rm "$before"
tr '\\0\\n' '\\n?' < /tmp/found | awk 'NR <= 50000'`,
      own.map((folder) => `${folder}\n`).join(""),
    );
    return judgeFilesTouched(lines(out)).map((name) => `${volume}: ${name}`);
  });
}

/** What the api of every version removes when it starts: the rests of copies that were interrupted. */
const RESTS = /^\.\/(staging\/|homes\/\.([^/]*\.staging-|recovery-))/;

/**
 * The files from before that are not the same any more. Each line holds what happened, the type
 * and the path. A folder changes with what is in it, so it counts only when nothing else tells why.
 */
export function judgeFilesTouched(found) {
  const all = found.map((line) => {
    const [what, type, ...rest] = line.split("\t");
    return { what, type, name: rest.join("\t") };
  });
  const explained = new Set(
    all.map(({ what, name }) => (what === "filled" ? name : path.dirname(name))),
  );
  return all
    .filter(
      ({ what, type, name }) =>
        what !== "filled" && !RESTS.test(name) && !(type === "directory" && explained.has(name)),
    )
    .map(({ what, name }) => (what === "gone" ? `${name} (gone)` : name));
}
