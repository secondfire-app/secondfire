#!/usr/bin/env node
// Opens the site. The only script that publishes ports.
import {
  assertStopped,
  loadFrontDoor,
  loadStack,
  readRecord,
  requireCopied,
  runScript,
  startOpen,
  writeRecord,
} from "./cutover-lib.mjs";

runScript({
  about: `Opens the site on the project that was started last: the new one after cutover-switch.mjs,
the previous one after a rollback before reopening. Without --apply it only checks.`,
  options: { apply: false },
  extraHelp: "\n  --apply                     Do it",
  main(opts) {
    const record = readRecord(opts);
    const returned = record?.phase === "returned" && record.source === opts.sourceProject;
    if (!returned && requireCopied(opts, record).phase !== "started")
      throw new Error("Run cutover-switch.mjs --apply and test the site first.");
    const [project, other] = returned
      ? [opts.sourceProject, opts.targetProject]
      : [opts.targetProject, opts.sourceProject];
    const stack = loadStack(opts.composeFiles, opts.envFile, project);
    const door = loadFrontDoor(opts, project);
    assertStopped(other);
    if (!opts.apply) {
      console.log(`Would open the site on "${project}". Nothing was changed. Repeat with --apply.`);
      return;
    }
    // Recorded first: from here on people can write, and only this project has their data.
    if (!returned) writeRecord(opts, { ...record, opened: true });
    startOpen(stack);
    if (door) startOpen(door);
    console.log(`The site is open on "${project}".`);
  },
});
