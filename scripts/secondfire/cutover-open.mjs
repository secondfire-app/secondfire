#!/usr/bin/env node
// Opens the site. The only script that publishes ports.
import {
  assertStopped,
  loadStack,
  readRecord,
  requireCopied,
  requireFinished,
  requireTested,
  runScript,
  servicesToStart,
  startOpen,
  wentBack,
  writeRecord,
} from "./cutover-lib.mjs";
import { requireDatabase } from "./cutover-lib-database.mjs";
import {
  findPreviousDoor,
  loadFrontDoor,
  readFrontDoor,
  requireDoorBack,
  startPreviousDoor,
} from "./cutover-lib-door.mjs";

runScript({
  about: `Opens the site on the project that was started last: the new one after cutover-switch.mjs,
the previous one after a rollback before reopening. It opens only what the last step started closed
and finished. Without --apply it only checks.`,
  options: { apply: false },
  extraHelp: "\n  --apply                     Do it",
  main(opts) {
    const record = readRecord(opts);
    requireFinished(record, "opening", "reopening");
    const returned = wentBack(record);
    if (!returned && requireCopied(opts, record).phase === "copied")
      throw new Error("Run cutover-switch.mjs --apply and test the site first.");
    const [project, other] = returned
      ? [opts.sourceProject, opts.targetProject]
      : [opts.targetProject, opts.sourceProject];
    const stack = loadStack(opts.composeFiles, opts.envFile, project);
    const services = servicesToStart(opts, stack, record);
    // The previous project has its own front door, made by hand.
    const oldDoor = returned ? findPreviousDoor(opts, record, readFrontDoor(opts)) : undefined;
    if (oldDoor) requireDoorBack(record, oldDoor);
    const door = returned ? undefined : loadFrontDoor(opts, stack);
    assertStopped(other);
    const mode = returned ? "before-reopen" : "after-reopen";
    const repeat =
      returned || record.opened
        ? `cutover-rollback.mjs --mode ${mode} --apply`
        : "cutover-switch.mjs --apply";
    requireTested(record, stack, door, repeat);
    requireDatabase(stack, record.database);
    if (!opts.apply) {
      console.log(`Would open the site on "${project}". Nothing was changed. Repeat with --apply.`);
      return;
    }
    // Recorded first: from here on people can write, and only this project has their data.
    const next = { ...record, opened: record.opened || !returned };
    writeRecord(opts, { ...next, phase: returned ? "reopening" : "opening" });
    startOpen(stack, services);
    if (door) startOpen(door);
    if (oldDoor) startPreviousDoor(oldDoor);
    writeRecord(opts, { ...next, phase: returned ? "reopened" : "open" });
    console.log(`The site is open on "${project}".`);
  },
});
