#!/usr/bin/env node
import { requireNoRestrictedCredits } from "./update/credit-guard.mjs";
// Goes back to the version in use before the update, from any point of it, and opens the site.
import {
  closedFor,
  databaseNow,
  goBack,
  readUpdate,
  requirePair,
  runUpdate,
  tooLate,
  updateToUndo,
} from "./update-lib.mjs";
import { judge } from "./update-lib-database.mjs";

runUpdate({
  about: `Goes back to the version from before the last update, and opens the site. It works after
an interruption at any point, while the new version waits for its test, and after the site opened.
The database stays the same, with all that people wrote. Only one that the version from before
cannot use is replaced with the backup: by itself while the site was never open, and only with
--from-backup afterwards. After that, the update before can be undone too, with its own files.
Without --apply it only checks.`,
  flags: { apply: false, fromBackup: false },
  extraHelp: `
  --from-backup               The owner accepts to lose what people wrote after the backup
  --apply                     Do it`,
  main(opts) {
    const last = readUpdate(opts);
    const update = updateToUndo(last);
    if (!update) throw new Error("There is no update to go back from. Nothing was changed.");
    requirePair(opts, last);
    const { opened, phase } = update;
    if (opts.fromBackup && !update.backup) throw new Error("This update has no backup.");
    // Before anything stops: a refused return leaves the current site as it was.
    const database = databaseNow(opts, update.database);
    if (database)
      requireNoRestrictedCredits(database, {
        from: update.from,
        fromBackup: opts.fromBackup || update.fromBackup,
      });
    else if (opened && phase !== "returning")
      throw new Error("Start PostgreSQL before checking whether you can return.");
    if (database && opened && !opts.fromBackup && phase !== "returning") {
      const reasons = judge(database, update.needs);
      if (reasons.length) throw new Error(tooLate(reasons, update));
    }
    console.log(
      opts.fromBackup || update.fromBackup
        ? `What people wrote after ${update.savedAt} will not be in the database.`
        : "What people wrote stays in the database.",
    );
    if (!opts.apply) {
      console.log(`Would go back from "${phase}". Nothing was changed. Repeat with --apply.`);
      return;
    }
    // A return that was interrupted counts from its own beginning.
    const closedAt = opened && phase !== "returning" ? new Date().toISOString() : update.closedAt;
    const state = { ...update, closedAt };
    goBack(opts, state, { fromBackup: opts.fromBackup });
    console.log(
      `The site is open again with the version from before. It was closed for ${closedFor(state)}.`,
    );
    if (update.folder) console.log(`Backup of before the update: ${update.folder}`);
  },
});
