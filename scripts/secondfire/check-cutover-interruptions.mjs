#!/usr/bin/env node
// Kills every script of the cutover at every change it makes to Docker, one at a time. After each
// one the site must refuse to open, and the command that the refusal names must finish the work.
// Needs what rehearsal/small-install.mjs needs, on Linux.
//
//   node scripts/secondfire/check-cutover-interruptions.mjs <copy-ahead|before-opening|way-back|after-opening>
import assert from "node:assert/strict";
import { chmodSync, readFileSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import {
  after,
  apply,
  backward,
  before,
  beforeReopen,
  cleanUp,
  compose,
  dir,
  doorAfter,
  doorCompose,
  down,
  file,
  fillPrevious,
  fingerprint,
  forward,
  id,
  inVolume,
  isOpen,
  migrate,
  names,
  newData,
  newDatabase,
  next,
  oldData,
  oldDoorState,
  port,
  record,
  run,
  running,
  sql,
  start,
  startPrevious,
  step,
} from "./rehearsal/small-install.mjs";

// Stands in for docker. It counts the changes, and at the chosen one it kills the script that
// asked for it: before the change or, for the long ones, also half a second into it, together
// with the command, as a lost connection does.
const wrapper = file(
  "docker",
  `#!/bin/bash
export PATH=${JSON.stringify(process.env.PATH)}
long=
case " $* " in
  *" --project-name "*" up "* | *" --project-name "*" down "*) long=yes ;;
  " run "*"-cutover:/record:ro "*) exec docker "$@" ;;
  " run "*"-cutover:/record "*) ;;
  " run "*":/dst "*) long=yes ;;
  *" exec "*" ON_ERROR_STOP=1 "*) ;;
  " stop "* | " start "* | " rm "* | " rename "* | " network connect "* | " network disconnect "*) ;;
  *) exec docker "$@" ;;
esac
count() { echo $(($(cat "$POINTS") + 1)) >"$POINTS"; [ "$(cat "$POINTS")" = "$KILL_AT" ]; }
if count; then
  echo "before: $*" >"$POINTS.killed"
  kill -9 $PPID
  exit 1
fi
if [ -n "$long" ] && count; then
  echo "during: $*" >"$POINTS.killed"
  setsid docker "$@" <&0 &
  sleep 0.5
  kill -9 $PPID
  kill -9 -- -$!
  exit 1
fi
exec docker "$@"
`,
);
chmodSync(wrapper, 0o755);

const realPorts = () =>
  [port, port + 1].filter((number) => running(`name=${id}`).includes(`127.0.0.1:${number}->`));

/** A helper container outlives the script that started it. */
async function helperGone() {
  for (let i = 0; i < 120; i += 1) {
    if (!running(`name=^${after}-cutover-helper$`)) return;
    await sleep(500);
  }
  assert.fail("the helper container is still running");
}

let interrupted = 0;
/** Kills a script at one point. False when it has no such point, and so finished. */
async function kill(script, args, at) {
  const points = file("points", "0");
  rmSync(`${points}.killed`, { force: true });
  const env = { PATH: `${dir}:${process.env.PATH}`, POINTS: points, KILL_AT: String(at) };
  const { signal, status, output } = start(script, [...args, apply], { env });
  if (signal !== "SIGKILL") {
    assert.equal(status, 0, `${script}\n${output}`);
    assert.ok(Number(readFileSync(points, "utf8")) < at, `${script} was not killed at ${at}`);
    return false;
  }
  interrupted += 1;
  const what = readFileSync(`${points}.killed`, "utf8").trim().slice(0, 160);
  console.log(`  ${script} killed at ${at}, ${what}`);
  await helperGone();
  return true;
}

/** Kills it, checks that the site does not open, and repeats it. */
async function interrupt(script, args, at, opening) {
  if (!(await kill(script, args, at))) return false;
  // The first change is the record: killed before it, nothing began.
  if (at > 1) {
    const ports = realPorts();
    const mode = args[0] === "--mode" ? ` --mode ${args[1]}` : "";
    run("open", [...opening, apply], new RegExp(`Repeat cutover-${script}\\.mjs${mode} --apply`));
    assert.deepEqual(realPorts(), ports, "a refused opening changed what is open");
  }
  run(script, [...args, apply]);
  return true;
}

/** An opening that was killed is the only thing that can still open the site. */
async function interruptOpening(args, at) {
  if (!(await kill("open", args, at))) return false;
  run("open", [...args, apply]);
  return true;
}

/** What a finished return leaves: the front door as it was, the site closed or open, the data. */
function checkReturn(handMade, open) {
  assert.equal(isOpen(), open);
  assert.deepEqual(oldDoorState(), handMade);
  assert.equal(names(before, "before"), "ada,nora");
}

const parts = {
  async "copy-ahead"(handMade) {
    step("The copy ahead, with the site open");
    // The rounds start from the volumes of a first attempt, whose database was already migrated.
    for (const script of ["stop", "copy-volumes"]) run(script, [...forward, apply]);
    migrate();
    run("rollback", [...beforeReopen, apply]);
    run("open", [...backward, apply]);
    const migrated = fingerprint(newDatabase);
    for (let at = 1; await kill("copy-ahead", forward, at); at += 1) {
      checkReturn(handMade, true);
      run("switch", [...forward, apply], /started again after the copy/);
      inVolume(oldData, `echo ${at} > homes/bot/round; echo ${at} > homes/bot/new${at}`);
      // Without the repetition, the next round finds what this one left.
      if (at % 2) run("copy-ahead", [...forward, apply]);
    }
    // Killed just before it noted that one was made, it makes another: never a partial one.
    const setAside = record().setAside.map(({ volume }) => fingerprint(volume));
    assert.ok(setAside.length && setAside.length < 3, `${setAside.length} set aside`);
    assert.ok(setAside.every((digest) => digest === migrated));
    for (const script of ["stop", "copy-volumes", "switch"]) run(script, [...forward, apply]);
    assert.equal(fingerprint(newData), fingerprint(oldData));
    assert.equal(names(after, "after"), "ada,nora");
  },

  async "before-opening"(handMade) {
    step("Before the site opens on the new project");
    for (let at = 1, more = true; more; at += 1) {
      const found = [];
      found.push(await interrupt("stop", forward, at, forward));
      assert.deepEqual(realPorts(), []);
      found.push(await interrupt("copy-volumes", forward, at, forward));
      found.push(await interrupt("switch", forward, at, forward));
      assert.equal(names(after, "after"), "ada,nora");
      found.push(await interrupt("rollback", beforeReopen, at, backward));
      checkReturn(handMade, false);
      found.push(await interruptOpening(backward, at));
      checkReturn(handMade, true);
      more = found.some(Boolean);
    }
  },

  async "way-back"(handMade) {
    step("The way back stays free after an interruption");
    const steps = ["stop", "copy-volumes", "switch"];
    for (const last of steps) {
      for (const script of steps.slice(0, steps.indexOf(last))) run(script, [...forward, apply]);
      assert.ok(await kill(last, forward, 3));
      run("rollback", [...beforeReopen, apply]);
      checkReturn(handMade, false);
      run("open", [...backward, apply]);
      checkReturn(handMade, true);
    }
  },

  async "after-opening"() {
    step("After the site opened on the new project");
    for (const script of ["stop", "copy-volumes"]) run(script, [...forward, apply]);
    migrate();
    run("switch", [...forward, apply]);
    assert.ok(await interruptOpening(forward, 3));
    assert.equal(isOpen(), true);
    sql(after, "INSERT INTO after_notes (name) VALUES ('elena')");
    for (let at = 1, more = true; more; at += 1) {
      // The first round goes back to the previous version, the next one forward again, and so on.
      const files = at % 2 ? backward : forward;
      doorCompose(doorAfter, "stop");
      down(after);
      compose(after, next, "up", "-d", "--wait", "postgres");
      const table = at % 2 ? ["after", "before"] : ["before", "after"];
      sql(after, `ALTER TABLE ${table[0]}_notes RENAME TO ${table[1]}_notes`);
      const mode = ["--mode", "after-reopen", ...files];
      const found = [await interrupt("rollback", mode, at, files)];
      assert.equal(isOpen(), false);
      found.push(await interruptOpening(files, at));
      assert.equal(isOpen(), true);
      assert.equal(names(after, table[1]), "ada,nora,elena");
      more = found.some(Boolean);
    }
  },
};

try {
  const part = parts[process.argv[2]];
  if (!part) throw new Error(`Choose one of: ${Object.keys(parts).join(", ")}`);
  startPrevious();
  fillPrevious();
  await part(oldDoorState());
  console.log(`The scripts recovered from ${interrupted} interruptions.`);
} finally {
  cleanUp();
}
