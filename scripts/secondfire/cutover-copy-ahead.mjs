#!/usr/bin/env node
// Does the long part of the copy while the site is open. The result is never a finished copy.
import {
  assertStopped,
  assertUnused,
  loadStack,
  readRecord,
  requireFinished,
  runScript,
  wentBack,
} from "./cutover-lib.mjs";
import { copyAhead, measure, planCopy, readAhead } from "./cutover-lib-volumes.mjs";

runScript({
  about: `Copies the files of the previous project to the new volumes while the site is open, so that
cutover-copy-volumes.mjs only has to copy what changed since then. Repeat it as often as you like:
each time it copies only the differences. It only reads the volumes in use, and leaves databases
to cutover-copy-volumes.mjs. Without --apply it counts the files and estimates the time with the site closed.`,
  options: { apply: false, readAll: false, minFreeGb: 3, rest: 1 },
  extraHelp: `
  --apply                     Do it
  --min-free-gb <n>           Space to keep free after the copy (default: 3)
  --read-all                  Read every file again on both sides, also those that did not change
  --rest <n>                  Pause after each piece of work, as a multiple of the time it took
                              (default: 1). More is gentler on the site and slower. 0 never pauses`,
  main(opts) {
    if (!(Number(opts.rest) >= 0)) throw new Error("--rest needs a number, 0 or more.");
    const source = loadStack(opts.composeFiles, opts.envFile, opts.sourceProject);
    const target = loadStack(opts.composeFiles, opts.envFile, opts.targetProject);
    const record = readRecord(opts);
    requireFinished(record);
    if (record && !record.opened && !wentBack(record))
      throw new Error(
        "The site is closed for the cutover. Run cutover-copy-volumes.mjs --apply, or go back with cutover-rollback.mjs --mode before-reopen --apply.",
      );
    assertStopped(opts.targetProject);
    const ahead = readAhead(opts);
    const plan = planCopy(opts, source, target, record, ahead);
    assertUnused(plan.pairs.map((pair) => pair.target));
    measure(opts, plan, ahead, opts.minFreeGb);
    if (!opts.apply) {
      for (const pair of plan.aside) console.log(`Would set aside ${pair.target}`);
      console.log("Nothing was changed. Repeat with --apply.");
      return;
    }
    const next = copyAhead(opts, plan, record, Number(opts.rest));
    measure({ ...opts, readAll: false }, { ...plan, aside: [] }, next, opts.minFreeGb);
    console.log(
      "The copy ahead is done. It is not a finished copy: cutover-copy-volumes.mjs finishes it with the site closed.",
    );
  },
});
