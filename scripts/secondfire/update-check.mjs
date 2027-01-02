#!/usr/bin/env node
// Everything to know before an update, with the site open.
import { lines, listed, runDocker } from "./cutover-lib.mjs";
import { attachedFiles } from "./cutover-lib-files.mjs";
import { migrationsOfImage } from "./cutover-lib-version.mjs";
import { pendingDrops, returnToClose } from "./update/update-lib-drops.mjs";
import {
  dependsOnWaiting,
  keptReturnLines,
  keptWaiting,
  requireRegistry,
  sqlOfImage,
} from "./update/update-lib-kept.mjs";
import {
  earlierUpdate,
  inspect,
  LIST,
  readUpdate,
  requireNoUpdate,
  requireSpace,
  runUpdate,
  timed,
  updateToUndo,
  writeCheck,
} from "./update-lib.mjs";
import {
  applied,
  deferredOfImage,
  describeTimes,
  planMigrations,
  tryMigrations,
} from "./update-lib-database.mjs";

runUpdate({
  about: `Checks that an install can be updated, and that it can come back afterwards. It runs the
migrations of the new version on a trial copy of the database, "update_trial", and removes it.
Nothing else changes, and the site stays open. Run it again whenever one of the two versions, the
settings or the migrations change.`,
  flags: { acceptNoReturn: false, endPreviousReturn: false },
  extraHelp: `
  --end-previous-return       The owner accepts closing the earlier return for pending drops
  --accept-no-return          The owner accepts an update without a way back`,
  main(opts) {
    console.log(`Docker ${runDocker(["version", "--format", "{{.Server.Version}}"])}`);
    console.log(`Compose ${runDocker(["compose", "version", "--short"])}`);
    const last = readUpdate(opts);
    requireNoUpdate(last);
    const found = timed("Look at both versions", () => inspect(opts));
    const { database, services, stacks, from, to, images, known, held } = found;
    console.log(`From ${images.from} to ${images.to}.`);
    console.log(`Database of api and worker, today and with the new files: ${database.name}`);
    console.log(attachedFiles(opts.next, opts.project, database).text);
    requireSpace(opts, database, 2);
    const off = Object.keys(stacks.next.services).filter((name) => !services.includes(name));
    console.log(`Services that will run: ${listed(services)}`);
    console.log(`Services that stay off: ${listed(off)}`);

    const done = applied(database);
    const nextNames = [...migrationsOfImage(to).keys()].sort();
    const plan = planMigrations({
      ...{ done, inUse: known, next: nextNames },
      deferred: deferredOfImage(to),
    });
    console.log(`Migrations that run: ${listed(plan.runs)}`);
    console.log(
      `Migrations that wait for a later update, because the version in use reads what they remove: ${listed(plan.waits)}`,
    );
    // Only the six recorded removals may stay waiting while other migrations
    // run. They are already limited to names waitingOn accepted. Anything
    // else keeps the refusal below. --end-previous-return is not set here.
    const kept = keptWaiting(held);
    let keptRuns = false;
    if (held.length) {
      if (kept && plan.runs.length) {
        const blocked = Object.entries(sqlOfImage(to, plan.runs))
          .filter(([, text]) => dependsOnWaiting(text, kept).length)
          .map(([name]) => name);
        if (blocked.length)
          throw new Error(
            `These migrations depend on a removal that is still waiting: ${listed(blocked)}. They cannot run while those removals stay waiting.`,
          );
        console.log(
          `These stay waiting. They are already recorded and were never tried: ${listed(kept)}. The migrations that run do not name them.`,
        );
        keptRuns = true;
      } else if (plan.runs.length)
        throw new Error(
          `${LIST} leaves out migrations that wait, and then an update may run none. This one would run ${listed(plan.runs)}. Write the whole list of the version in use, or install a version without new migrations.`,
        );
      else
        console.log(
          `This update runs no migration. These were waiting and go on waiting, because ${LIST} leaves them out: ${listed(held)}`,
        );
    }
    // Names and counts only. The trial below is the temporary copy.
    requireRegistry(database, known, { runs: plan.runs, kept, imageNames: nextNames });
    if (plan.waits.includes("20270316010000_drop_legacy_boards"))
      console.log(
        "The worker copies legacy boards after opening. Check its startup and the copied lists before the next update. Returning does not sync later edits between boards and lists.",
      );
    const closing = returnToClose(
      pendingDrops(known, done),
      updateToUndo(last) ?? last,
      opts.endPreviousReturn,
    );
    const earlier = earlierUpdate(last, from);
    const result = timed("Try the migrations on a copy of the database", () =>
      tryMigrations({ ...found, plan, earlierNeeds: earlier?.needs }),
    );
    console.log(describeTimes(result.seconds));
    if (result.changes.length)
      console.log(
        `Note: the update changes what is already written in ${listed(result.changes)}. Going back keeps the new values.`,
      );
    const { needs, reasons, checkedDrops, earlierReasons } = result;
    const earlierPossible =
      Boolean(earlier) && Array.isArray(earlierReasons) && !earlierReasons.length;
    if (keptRuns && !reasons.length)
      for (const line of keptReturnLines(earlier, earlierPossible)) console.log(line);
    writeCheck(opts, {
      from,
      to,
      database: database.name,
      applied: done,
      held,
      runs: plan.runs,
      needs,
      reasons,
      checkedDrops,
      closing,
      earlierPossible,
    });
    if (!reasons.length) {
      console.log(
        "Way back: open. After the site opens, going back keeps what people wrote, until the next update.",
      );
    } else {
      console.log(
        `Way back: ONLY UNTIL THE SITE OPENS. After that the version in use cannot work with the new database, and only the backup is left, without what people wrote in the meantime:\n${lines(
          reasons.join("\n"),
        )
          .map((reason) => `  - ${reason}`)
          .join("\n")}`,
      );
      if (!opts.acceptNoReturn)
        throw new Error(
          "This update cannot be undone once the site is open. Tell the owner. When they accept, add --accept-no-return here and to update-apply.mjs.",
        );
    }
    console.log("Checks passed.");
  },
});
