#!/usr/bin/env node
// Opens the site on the new version, once it was tested.
import { listed, loadStack, requireTested, servicesToStart, startOpen } from "./cutover-lib.mjs";
import { requireDatabase } from "./cutover-lib-database.mjs";
import { loadFrontDoor } from "./cutover-lib-door.mjs";
import { migrationsOfImage } from "./cutover-lib-version.mjs";
import {
  keptReturnLines,
  keptWaiting,
  requireRegistry,
  stillWaiting,
} from "./update/update-lib-kept.mjs";
import {
  closedFor,
  databaseNow,
  LIST,
  RETURN,
  readUpdate,
  requireList,
  runUpdate,
  timed,
  writeUpdate,
} from "./update-lib.mjs";

runUpdate({
  about: `Opens the site on the version that update-apply.mjs started closed.
Without --apply it only checks.`,
  flags: { apply: false, acceptChangedFiles: false },
  extraHelp: `
  --accept-changed-files      The changed files that update-apply.mjs listed are as they must be
  --apply                     Do it`,
  main(opts) {
    const update = readUpdate(opts);
    if (!["started", "opening"].includes(update?.phase))
      throw new Error("No update is waiting to be opened. Run update-apply.mjs first.");
    if (update.touched.length && !opts.acceptChangedFiles)
      throw new Error(
        `The new version changed ${update.touched.length} files from before. Look at the list that update-apply.mjs printed. Then add --accept-changed-files, or run ${RETURN}.`,
      );
    const stack = loadStack(opts.next.composeFiles, opts.next.envFile, opts.project);
    const door = loadFrontDoor(opts.next, stack);
    requireTested(update, stack, door, `${RETURN}, then the update again`);
    requireDatabase(stack, update.database);
    // Opening runs migrate once more, with the environment file as it is now.
    const tested = update.held ?? [];
    const { held, known } = requireList(opts.next, stack, update.from, () => tested);
    if (held.join() !== tested.join())
      throw new Error(
        `${LIST} in ${opts.next.envFile} is not the one of the test. Opening would now run ${listed(tested)}. Write it as it was.`,
      );
    const services = servicesToStart(opts.next, stack);
    const database = () => {
      const found = databaseNow(opts, update.database);
      if (!found) throw new Error("PostgreSQL is not running.");
      return found;
    };
    requireRegistry(database(), known, {
      runs: [],
      kept: keptWaiting(held),
      imageNames: [...migrationsOfImage(stack.services.migrate.image).keys()],
    });
    stillWaiting(database(), update.held ?? []);
    if (!opts.apply) {
      console.log("Would open the site on the new version. Repeat with --apply.");
      return;
    }
    // Written first: from here on people can write on the new version.
    writeUpdate(opts, { ...update, phase: "opening", opened: true });
    timed("Open", () => {
      startOpen(stack, services);
      if (door) startOpen(door);
    });
    stillWaiting(database(), update.held ?? []);
    writeUpdate(opts, { ...update, phase: "open", opened: true });
    console.log(`The site is open on the new version. It was closed for ${closedFor(update)}.`);
    console.log(
      update.accepted.length
        ? "There is no way back that keeps what people write from now on."
        : `Until the next update, ${RETURN} goes back and keeps what people write.`,
    );
    if (keptWaiting(update.held ?? []) && !update.accepted.length)
      for (const line of keptReturnLines(update.earlier, update.earlierPossible)) console.log(line);
  },
});
