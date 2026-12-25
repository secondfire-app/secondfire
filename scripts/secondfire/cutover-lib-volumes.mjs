// Copies the volumes of the previous project to the new one, in two parts.
//
// - Ahead, while the site is open, as often as wanted. It leaves in the new volumes a base that is
//   never taken for a finished copy: only the last part writes the phase "copied" in the record.
// - With the site closed. It copies what is new, changed or gone, and stops unless both volumes
//   are equal. cutover-volume-sync.pl does the work and says how it knows that files are equal.
//
// A volume with a PostgreSQL cluster has no base. A copy made while PostgreSQL writes is useless,
// and the one of an earlier attempt was already migrated, so it is always copied whole, with the
// site closed. The first part sets such an earlier copy aside and leaves the new volume empty.
import { readFileSync } from "node:fs";
import {
  botComputers,
  contents,
  createdAt,
  createVolume,
  duration,
  helper,
  listVolumes,
  PROJECT_LABEL,
  readRecord,
  readState,
  recordVolume,
  VOLUME_LABEL,
  volumeExists,
  writeRecord,
  writeState,
} from "./cutover-lib.mjs";

const SYNC = readFileSync(new URL("./cutover-volume-sync.pl", import.meta.url), "utf8");
const GB = 1024 ** 3;
/** While people work: one processor at most, last in line, and little memory for cached files. */
const GENTLE = ["--cpus", "1", "--cpu-shares", "128", "--memory", "1g"];
/** With the site closed nobody else needs the processors. */
const JOBS = 4;

/**
 * Runs cutover-volume-sync.pl on one volume, or from one volume to another. What runs while the
 * site is open is gentle.
 */
function sync(opts, mode, from, to, settings = {}, gentle = ["ahead", "plan"].includes(mode)) {
  const readOnly = mode === "plan" ? ":ro" : "";
  const state = recordVolume(opts.targetProject);
  // Docker would make a volume that does not exist.
  const mounted = (volume) => volume && (mode !== "plan" || volumeExists(volume));
  const values = Object.entries(settings).map(([key, value]) => `${key}=${value}`);
  const out = helper(
    opts,
    [
      ...(from ? [`${from}:/src:ro`] : []),
      ...(mounted(to) ? [`${to}:/dst${readOnly}`] : []),
      ...(settings.list && mounted(state) ? [`${state}:/state${readOnly}`] : []),
    ],
    `exec ${gentle ? "nice -n 19 ionice -c 3 " : ""}perl - ${[mode, ...values].join(" ")}`,
    SYNC,
    { limits: gentle ? GENTLE : [], show: gentle && mode !== "plan" },
  );
  return JSON.parse(out);
}

/** Changes when anything in the volume changes, even if it is put back as it was. */
export const volumeState = (opts, volume) =>
  sync(opts, "state", volume, undefined, { jobs: JOBS }).state;

const settingsOf = (opts, pair) => ({
  whole: pair.whole ? 1 : 0,
  list: `${pair.target}.list`,
  trust: opts.readAll ? 0 : 1,
});

/** What the operator chose for the work with the site open. */
const calm = (opts) => ({ rest: Number(opts.rest), keep: Number(opts.minFreeGb) * GB });

// What the copy ahead did: { source, volumes: { <target>: { createdAt, kept, finishedAt, slowness } } }
// "kept" is only there while a database that is already set aside is being emptied.

export function readAhead(opts) {
  if (!volumeExists(recordVolume(opts.targetProject))) return undefined;
  const ahead = readState(opts, "ahead");
  return ahead?.source === opts.sourceProject ? ahead : undefined;
}

/** One line that says whether the long part of the copy was already done. */
export function describeAhead(ahead) {
  const times = Object.values(ahead?.volumes ?? {}).map(({ finishedAt }) => finishedAt);
  return times.length && times.every(Boolean)
    ? `Last copy ahead: ${times.sort()[0]}.`
    : "Note: there is no finished copy ahead, so the site would stay closed for the whole copy. Run cutover-copy-ahead.mjs --apply first, with the site open.";
}

// Plan

/** Checks everything a copy needs, without changing anything. The preflight runs it too. */
export function planCopy(opts, source, target, record, ahead) {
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

  const held = contents(opts, [
    ...known,
    ...pairs.map((pair) => pair.target).filter((name) => existing.includes(name)),
  ]);
  if (!known.some((name) => held.get(name).database))
    throw new Error(`No volume of "${opts.sourceProject}" holds a PostgreSQL database.`);
  for (const pair of pairs)
    pair.whole = held.get(pair.source).database || Boolean(held.get(pair.target)?.database);

  const filled = pairs.filter((pair) => held.get(pair.target)?.data);
  // Data is ours only in the very volume that a copy filled, not in another one with its name. The
  // copy ahead never fills one with a database.
  const begun = ({ target: name }) => {
    const state = ahead?.volumes[name];
    return state?.createdAt === createdAt(name) ? state : undefined;
  };
  const copied = [...(record?.volumes ?? []), ...(record?.targets ?? [])];
  const ours = (pair) =>
    copied.some(
      (copy) => copy.target === pair.target && copy.createdAt === createdAt(pair.target),
    ) ||
    (!pair.whole && begun(pair));
  const unknown = filled.filter((pair) => !ours(pair));
  if (unknown.length)
    throw new Error(
      `These volumes already hold data that no cutover put there: ${unknown.map((pair) => pair.target).join(", ")}. Find out what they are first.`,
    );
  // The site never opened on the other volumes, so they hold a copy and what the tests wrote:
  // they serve as a base, and every file that is not equal to the original is replaced. After an
  // unfinished copy, what was there before is already set aside.
  const aside = record?.unfinished ? [] : filled.filter((pair) => pair.whole && !begun(pair)?.kept);
  return { pairs, aside, computers: botComputers(known) };
}

// Files and bytes for each second, on the slow side of what a real server did.
const SPEED = { copy: [3500, 200e6], check: [2200, 100e6] };
const seconds = (speed, files, bytes) => files / speed[0] + bytes / speed[1];
const effort = ({ copyFiles, checkFiles, workBytes }) =>
  copyFiles + checkFiles === 0
    ? 0
    : seconds(SPEED.copy, copyFiles, (workBytes * copyFiles) / (copyFiles + checkFiles)) +
      seconds(SPEED.check, copyFiles + checkFiles, workBytes);

/**
 * Counts files and bytes, checks the free space, and says how long the files would keep the site
 * closed. It looks at every name but opens no file.
 */
export function measure(opts, { pairs, aside }, ahead, minFreeGb = 3) {
  const plans = pairs.map((pair) => ({
    ...pair,
    ...sync(opts, "plan", pair.source, pair.target, {
      ...settingsOf(opts, pair),
      rest: Number(opts.rest ?? 0),
    }),
  }));
  let need = 0;
  let closed = 0;
  let total = { files: 0, bytes: 0 };
  console.log("Files to move, if the site closed now:");
  for (const plan of plans) {
    const { files, bytes, copyFiles, checkFiles, removeFiles, workBytes, whole } = plan;
    total = { files: total.files + files, bytes: total.bytes + bytes };
    const slowness = ahead?.volumes[plan.target]?.slowness ?? 1;
    // The last copy looks at every name twice on both sides, and the switch once more on one.
    closed += effort(plan) * slowness + (plan.scanSeconds + plan.compareSeconds) * 2.5 + 3;
    need += Math.max(0, plan.roomBytes - plan.freedBytes);
    if (aside.some(({ target }) => target === plan.target)) need += plan.freedBytes;
    const left = whole
      ? "a database, always copied whole with the site closed"
      : `${copyFiles} to copy, ${checkFiles} to compare, ${removeFiles} to remove (${size(workBytes)})`;
    console.log(`  ${plan.source}: ${files} files, ${size(bytes)}; ${left}`);
    if (!plan.knownDisk && !whole)
      console.log(
        `  Note: the disk of ${plan.source} is of a kind that may not keep the time of every change, so all its files are read again with the site closed.`,
      );
  }
  console.log(`  In all: ${total.files} files, ${size(total.bytes)}.`);
  // Read inside a container, so it is the disk Docker uses.
  const freeGb = Number(helper(opts, [], "df -Pk / | awk 'NR==2 {print $4}'")) / 1024 ** 2;
  const needGb = need / GB + Number(minFreeGb);
  console.log(`Docker disk: ${freeGb.toFixed(1)} GB free, ${needGb.toFixed(1)} GB needed.`);
  if (!(freeGb >= needGb)) throw new Error("Not enough free space on the Docker disk.");
  console.log(
    `Estimated time with the site closed, for the files only: ${duration(closed)}. Backups, migration, start and tests are not in it.`,
  );
  return plans;
}

const size = (bytes) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`;

// Copy

/**
 * Copies a volume with nothing writing to it, and stops unless the copy is identical. It works at
 * full speed, unless the site is open.
 */
function copyClosed(opts, from, to, settings, open = false) {
  console.log(`Copying ${from} to ${to}...`);
  const started = Date.now();
  const pace = open ? calm(opts) : { jobs: JOBS, keep: 0.5 * GB };
  const done = sync(opts, "close", from, to, { ...pace, ...settings }, open);
  const { files, bytes, copyFiles, checkFiles, removeFiles, state } = done;
  console.log(`Identical: ${files} files, ${bytes} bytes.`);
  console.log(
    `  Copied ${copyFiles}, compared ${checkFiles} more, removed ${removeFiles}, in ${duration((Date.now() - started) / 1000)}: names ${duration(done.scanSeconds)}, comparison ${duration(done.compareSeconds)}, copy ${duration(done.copySeconds)}, check ${duration(done.checkSeconds)}, disk ${duration(done.syncSeconds)}${open ? `, ${duration(done.restSeconds)} of it at rest` : ""}.`,
  );
  return { files, bytes, state };
}

/** Copies the databases of an earlier attempt to volumes of their own. */
function setAside(opts, aside, record, open) {
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const kept = [...(record.setAside ?? [])];
  for (const { key, target } of aside) {
    const volume = `${opts.targetProject}-aside-${key}-${stamp}`;
    // Docker would reuse it without a word, and the copy would replace what it holds.
    if (listVolumes().includes(volume))
      throw new Error(`Volume ${volume} already exists and was left alone. Repeat the command.`);
    createVolume(volume, []);
    const { files, bytes } = copyClosed(opts, target, volume, { whole: 1 }, open);
    kept.push({ volume, of: target, files, bytes });
    console.log(`Set aside: ${volume} (from ${target})`);
  }
  return kept;
}

const createTarget = (opts, { key, target }) =>
  createVolume(target, [`${PROJECT_LABEL}=${opts.targetProject}`, `${VOLUME_LABEL}=${key}`]);

/** The long part, while the site is open. It never touches the phase of the record. */
export function copyAhead(opts, { pairs, aside }, record, previous) {
  const command = "cutover-copy-ahead.mjs --apply";
  for (const pair of pairs) createTarget(opts, pair);
  // Written before any file: it says whose data is in these volumes.
  const ahead = { source: opts.sourceProject, volumes: {} };
  for (const { target, whole } of pairs) {
    const kept = whole && !aside.some((pair) => pair.target === target);
    // A run that copies only a few files says nothing about the speed of the disk.
    const slowness = previous?.volumes[target]?.slowness;
    ahead.volumes[target] = { createdAt: createdAt(target), kept, slowness };
  }
  writeState(opts, "ahead", ahead, command);
  if (aside.length) {
    writeRecord(opts, { ...record, setAside: setAside(opts, aside, record, true) }, command);
    for (const { target } of aside) ahead.volumes[target].kept = true;
    writeState(opts, "ahead", ahead, command);
  }
  for (const { target, whole } of pairs)
    if (whole) sync(opts, "empty", undefined, target, calm(opts), true);
  for (const pair of pairs) {
    const state = ahead.volumes[pair.target];
    if (!pair.whole) {
      console.log(`Copying ${pair.source} ahead to ${pair.target}...`);
      const started = Date.now();
      const done = sync(opts, "ahead", pair.source, pair.target, {
        ...settingsOf(opts, pair),
        ...calm(opts),
      });
      const worked = done.copySeconds + done.checkSeconds + done.syncSeconds;
      if (done.copyFiles + done.checkFiles >= 1000) state.slowness = worked / effort(done);
      console.log(
        `  ${done.files} files, ${size(done.bytes)}. Copied ${done.copyFiles}, compared ${done.checkFiles} more, removed ${done.removeFiles}. Changed in the meantime: ${done.later}. In ${duration((Date.now() - started) / 1000)}, ${duration(done.restSeconds)} of it at rest.`,
      );
    }
    state.kept = undefined;
    state.finishedAt = new Date().toISOString();
  }
  writeState(opts, "ahead", ahead);
  return ahead;
}

/** The last part, with the site closed. Only its end makes the copy valid. */
export function copyAll(opts, { pairs, aside }, record) {
  writeRecord(opts, { ...record, phase: "copying" });
  const next = { ...record, setAside: setAside(opts, aside, record) };
  for (const pair of pairs) createTarget(opts, pair);
  // When this copy is interrupted, the next one knows which volumes it may overwrite.
  const targets = pairs.map(({ target }) => ({ target, createdAt: createdAt(target) }));
  writeRecord(opts, { ...next, phase: "copying", unfinished: true, volumes: [], targets });
  const volumes = pairs.map((pair) => {
    const copy = copyClosed(opts, pair.source, pair.target, settingsOf(opts, pair));
    const { key, source, target } = pair;
    return { key, source, target, createdAt: createdAt(target), ...copy };
  });
  writeRecord(opts, {
    ...next,
    ...{ phase: "copied", unfinished: false, volumes, targets: undefined },
  });
}
