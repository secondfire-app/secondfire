#!/usr/bin/env node
// Starts the new project on the verified copy, closed to the public.
import {
  assertStopped,
  assertUnused,
  closedState,
  duration,
  listVolumes,
  loadStack,
  readRecord,
  requireCopied,
  runScript,
  servicesToStart,
  startClosed,
  writeRecord,
} from "./cutover-lib.mjs";
import { databaseInUse, forgetComputers, requireDatabase } from "./cutover-lib-database.mjs";
import { checkAddresses, loadFrontDoor } from "./cutover-lib-door.mjs";
import { volumeState } from "./cutover-lib-volumes.mjs";

runScript({
  about: `Starts the new project on the copied volumes. The site stays closed: every published
port moves to a random port on 127.0.0.1. cutover-open.mjs opens it.
Without --apply it only checks.`,
  options: { apply: false },
  extraHelp: "\n  --apply                     Do it",
  main(opts) {
    const target = loadStack(opts.composeFiles, opts.envFile, opts.targetProject);
    const door = loadFrontDoor(opts, target);
    const record = requireCopied(opts, readRecord(opts));
    if (record.opened)
      throw new Error("The site was already opened on this project. The copy is no longer valid.");
    const services = servicesToStart(opts, target, record);
    assertStopped(opts.sourceProject);
    checkAddresses(target);
    requireDatabase(target, record.database);
    assertUnused(record.volumes.map((volume) => volume.source));
    if (!opts.apply) {
      console.log("Would check that the previous volumes did not change since the copy.");
      console.log(`Would start "${opts.targetProject}", closed: ${services.join(", ")}`);
      console.log("Nothing was changed. Repeat with --apply.");
      return;
    }
    const existing = listVolumes();
    const looked = Date.now();
    for (const { source, state } of record.volumes)
      if (!existing.includes(source) || volumeState(opts, source) !== state)
        throw new Error(
          `${source} changed after the copy. Run cutover-copy-volumes.mjs --apply again.`,
        );
    console.log(
      `The previous volumes did not change since the copy. Looked in ${duration((Date.now() - looked) / 1000)}.`,
    );
    writeRecord(opts, { ...record, phase: "starting" });
    startClosed(target, services);
    // The worker is there, but off.
    forgetComputers(databaseInUse(opts.targetProject, { stopped: true }));
    if (door) startClosed(door);
    const tested = closedState(target, services, door);
    writeRecord(opts, { ...record, phase: "started", tested });
    console.log(`"${opts.targetProject}" is running. The site is still closed.`);
  },
});
