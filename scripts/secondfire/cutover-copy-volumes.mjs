#!/usr/bin/env node
// Finishes the copy of the previous project's volumes with the site closed, and records it.
import {
  assertStopped,
  assertUnused,
  loadStack,
  readRecord,
  requireFinished,
  runScript,
  wentBack,
} from "./cutover-lib.mjs";
import { copyAll, measure, planCopy, readAhead } from "./cutover-lib-volumes.mjs";

runScript({
  about: `Makes every volume of the new project identical to the one of the previous project. After
cutover-copy-ahead.mjs only what changed since then is left. Run it after cutover-stop.mjs.
Without --apply it only checks and shows the plan. No volume is ever deleted.`,
  options: { apply: false, readAll: false },
  extraHelp: `
  --apply                     Do it
  --read-all                  Read every file again on both sides, also those that did not change`,
  main(opts) {
    const source = loadStack(opts.composeFiles, opts.envFile, opts.sourceProject);
    const target = loadStack(opts.composeFiles, opts.envFile, opts.targetProject);
    assertStopped(opts.sourceProject);
    assertStopped(opts.targetProject);
    const record = readRecord(opts);
    if (!record || wentBack(record)) throw new Error("Run cutover-stop.mjs --apply first.");
    requireFinished(record, "copying", "starting");
    const ahead = readAhead(opts);
    const plan = planCopy(opts, source, target, record, ahead);
    const volumes = plan.pairs.flatMap((pair) => [pair.source, pair.target]);
    if (plan.computers.length)
      throw new Error(
        `Bot computers still use the previous volumes: ${plan.computers.map(({ name }) => name).join(", ")}. Run cutover-stop.mjs --apply again.`,
      );
    assertUnused(volumes);

    if (!opts.apply) {
      measure(opts, plan, ahead);
      for (const pair of plan.aside) console.log(`Would set aside ${pair.target}`);
      for (const pair of plan.pairs) console.log(`Would copy ${pair.source} to ${pair.target}`);
      console.log("Nothing was changed. Repeat with --apply.");
      return;
    }
    copyAll(opts, plan, record);
    console.log("All volumes copied and verified. The previous volumes were not changed.");
  },
});
