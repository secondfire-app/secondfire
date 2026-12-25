#!/usr/bin/env node
// Measures how long the files keep the site closed, on invented data as large as those of a real
// server: about 424,000 files and 9.5 GB of files, and a database of 31,000 files and 1.5 GB.
// Before every measure the files leave the memory, so each one is read from the disk.
// Needs what small-install.mjs needs, 30 GB of free disk, and a Linux machine for itself.
//
//   node scripts/secondfire/check-copy-ahead.mjs <scenario>
//
//   3000, 20000, 80000   that many files change between the copy ahead and the closing
//   twice                80000 files change, a second copy ahead, then 3000 more
//   first-attempt        the scripts of OLD_SCRIPTS copied everything and the site went back,
//                        as on the real server; then the scripts of today try again
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { duration } from "./cutover-lib.mjs";
import {
  after,
  apply,
  backward,
  before,
  beforeReopen,
  cleanUp,
  docker,
  fillPrevious,
  fingerprint,
  forward,
  helperImage,
  isOpen,
  migrate,
  names,
  newData,
  newDatabase,
  oldData,
  oldDatabase,
  record,
  startPrevious,
  step,
} from "./rehearsal/small-install.mjs";

const scenario = process.argv[2];
const scale = Number(process.env.SCALE ?? 1);
/** What the owner allows: all the work on the files with the site closed. */
const LIMIT = 120;
const FILL = readFileSync(new URL("./rehearsal/fill-volume.pl", import.meta.url), "utf8");
const KEEP = ["--min-free-gb", process.env.KEEP_GB ?? "1"];
const rows = [];

const fill = (volume, ...args) =>
  docker(
    [
      ...["run", "--rm", "-i", "--network", "none", "-v", `${volume}:/v`, "-w", "/v"],
      ...[helperImage, "perl", "-", ...args.map(String)],
    ],
    FILL,
  );

/** Forgets every file in memory, so the next command reads the disk as on a busy server. */
const cold = () =>
  docker([
    ...["run", "--rm", "--privileged", helperImage],
    ...["bash", "-c", "sync; echo 3 > /proc/sys/vm/drop_caches"],
  ]);

/** Runs a script on cold files, shows what it says, and returns the seconds it took. */
function measured(text, script, args, folder = "scripts/secondfire") {
  cold();
  const started = Date.now();
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [`${folder}/cutover-${script}.mjs`, ...args],
    { encoding: "utf8", maxBuffer: 64 << 20 },
  );
  const seconds = (Date.now() - started) / 1000;
  console.log(`${stdout}${stderr}`.replace(/^/gm, "    "));
  assert.equal(status, 0, `${script} failed`);
  rows.push([text, seconds]);
  console.log(`${text}: ${duration(seconds)}`);
  return seconds;
}

const change = async (number, word) => {
  step(`${number} files change, with the site open`);
  fill(oldData, "change", Math.round(number * scale), word);
  await sleep(3000);
};
const aheadOf = (text, rest = 0) =>
  measured(text, "copy-ahead", [...forward, "--rest", String(rest), ...KEEP, apply]);

/** Everything with the site closed, up to the new version that runs closed, and the way back. */
function closeAndReturn(folder) {
  const label = folder ? "Scripts of the first attempt: " : "";
  const stop = measured(`${label}stop`, "stop", [...forward, apply], folder);
  const copy = measured(`${label}last copy`, "copy-volumes", [...forward, apply], folder);
  const original = fingerprint(oldData);
  const database = fingerprint(oldDatabase);
  assert.equal(fingerprint(newData), original, "the files are not the same");
  assert.equal(fingerprint(newDatabase), database, "the database is not the same");
  migrate();
  const check = measured(`${label}switch`, "switch", [...forward, apply], folder);
  assert.equal(names(after, "after"), "ada,nora");
  measured(`${label}way back`, "rollback", [...beforeReopen, apply], folder);
  measured(`${label}open again`, "open", [...backward, apply], folder);
  assert.equal(isOpen(), true);
  assert.equal(names(before, "before"), "ada,nora");
  assert.equal(fingerprint(oldData), original, "the previous files changed");
  return { stop, copy, check };
}

const scenarios = {
  async twice() {
    aheadOf("First copy ahead");
    await change(80_000, "first");
    aheadOf("Second copy ahead, after 80000 changes");
    await change(3000, "second");
    return closeAndReturn();
  },
  async "first-attempt"() {
    closeAndReturn(process.env.OLD_SCRIPTS);
    assert.equal(record().phase, "reopened");
    await change(80_000, "day");
    aheadOf("Copy ahead on the volumes of the first attempt");
    await change(3000, "last");
    return closeAndReturn();
  },
};
for (const number of [3000, 20_000, 80_000])
  scenarios[number] = async () => {
    // Only one of them rests, as on the server: the others would only take longer.
    aheadOf(
      number === 3000 ? "First copy ahead, at rest half of the time" : "First copy ahead",
      number === 3000 ? 1 : 0,
    );
    await change(number, "day");
    if (number === 80_000) measured("Check without --apply", "copy-ahead", [...forward, ...KEEP]);
    return closeAndReturn();
  };

function summary({ stop, copy, check }) {
  const total = stop + copy + check;
  const text = [
    `## ${scenario}: ${duration(copy + check)} for the files with the site closed`,
    "",
    "Invented data on a machine of GitHub, not on the server. The files were read from the disk.",
    "",
    ...["| Step | Time |", "| --- | --- |"],
    ...rows.map(([name, seconds]) => `| ${name} | ${duration(seconds)} |`),
    `| **Stop, last copy and switch together** | **${duration(total)}** |`,
    "",
  ].join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  assert.ok(copy + check < LIMIT, `the files kept the site closed for ${duration(copy + check)}`);
}

try {
  if (!scenarios[scenario]) throw new Error(`Choose one of: ${Object.keys(scenarios).join(", ")}`);
  startPrevious();
  fillPrevious();
  step("Invented files");
  fill(oldData, "fill", scale);
  // PostgreSQL never looks into a folder that it did not make.
  docker([
    ...["run", "--rm", "--network", "none", "-v", `${oldDatabase}:/v`, "-w", "/v", helperImage],
    ...["bash", "-euc"],
    `cd "$(dirname "$(find . -path '*/global/pg_control')")/.."; mkdir base/filler; cd base/filler
head -c ${Math.round(1.4e9 * scale)} /dev/urandom | split -a 5 -b 47000 - part`,
  ]);
  await sleep(3000);
  summary(await scenarios[scenario]());
} finally {
  cleanUp();
}
