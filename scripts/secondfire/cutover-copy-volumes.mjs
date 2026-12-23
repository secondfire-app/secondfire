#!/usr/bin/env node
// Copies the previous project's volumes to the new project, and records the verified copy.
import {
  assertStopped,
  assertUnused,
  copyAll,
  loadStack,
  planCopy,
  readRecord,
  removeComputers,
  runScript,
} from "./cutover-lib.mjs";

runScript({
  about: `Copies every volume of the previous project to the new one and compares the result.
Removes the containers of this installation's bot computers first; their files stay.
Without --apply it only checks and shows the plan. No volume is ever deleted.`,
  options: { apply: false },
  extraHelp: "\n  --apply                     Do it",
  main(opts) {
    const source = loadStack(opts.composeFiles, opts.envFile, opts.sourceProject);
    const target = loadStack(opts.composeFiles, opts.envFile, opts.targetProject);
    assertStopped(opts.sourceProject);
    assertStopped(opts.targetProject);
    const record = readRecord(opts);
    const plan = planCopy(opts, source, target, record);
    const volumes = plan.pairs.flatMap((pair) => [pair.source, pair.target]);
    assertUnused(volumes, plan.computers);

    if (!opts.apply) {
      for (const { name } of plan.computers) console.log(`Would remove bot computer ${name}`);
      for (const pair of plan.filled) console.log(`Would set aside ${pair.target}`);
      for (const pair of plan.pairs) console.log(`Would copy ${pair.source} to ${pair.target}`);
      console.log("Nothing was changed. Repeat with --apply.");
      return;
    }
    removeComputers(plan.computers);
    assertUnused(volumes);
    const setAside = copyAll(opts, plan, record);
    for (const { volume, of } of setAside) console.log(`Set aside: ${volume} (from ${of})`);
    console.log("All volumes copied and verified. The previous volumes were not changed.");
  },
});
