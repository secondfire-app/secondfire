#!/usr/bin/env node
// Starts the new project on the verified copy, closed to the public.
import {
  assertStopped,
  assertUnused,
  fingerprint,
  listVolumes,
  loadFrontDoor,
  loadStack,
  readRecord,
  requireCopied,
  runScript,
  startClosed,
  writeRecord,
} from "./cutover-lib.mjs";

runScript({
  about: `Starts the new project on the copied volumes. The site stays closed: every published
port moves to a random port on 127.0.0.1. cutover-open.mjs opens it.
Without --apply it only checks.`,
  options: { apply: false },
  extraHelp: "\n  --apply                     Do it",
  main(opts) {
    const target = loadStack(opts.composeFiles, opts.envFile, opts.targetProject);
    const door = loadFrontDoor(opts, opts.targetProject);
    const record = requireCopied(opts, readRecord(opts));
    if (record.opened)
      throw new Error("The site was already opened on this project. The copy is no longer valid.");
    assertStopped(opts.sourceProject);
    assertUnused(record.volumes.map((volume) => volume.source));
    if (!opts.apply) {
      console.log("Would check that the previous volumes did not change since the copy.");
      console.log(`Would start "${opts.targetProject}", closed: ${target.active.join(", ")}`);
      console.log("Nothing was changed. Repeat with --apply.");
      return;
    }
    const existing = listVolumes();
    for (const { source, digest } of record.volumes)
      if (!existing.includes(source) || fingerprint(opts, source).digest !== digest)
        throw new Error(
          `${source} changed after the copy. Run cutover-copy-volumes.mjs --apply again.`,
        );
    writeRecord(opts, { ...record, phase: "started" });
    startClosed(target);
    if (door) startClosed(door);
    console.log(`"${opts.targetProject}" is running. The site is still closed.`);
  },
});
