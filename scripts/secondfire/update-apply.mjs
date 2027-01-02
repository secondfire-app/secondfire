#!/usr/bin/env node
// Closes the site, saves the database and starts the new version, still closed.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closedState, docker, listed, startClosed } from "./cutover-lib.mjs";
import { migrationsOfImage } from "./cutover-lib-version.mjs";
import { pendingDrops, protectDrops, returnToClose } from "./update/update-lib-drops.mjs";
import {
  keptReturnLines,
  keptWaiting,
  requireRegistry,
  stillWaiting,
} from "./update/update-lib-kept.mjs";
import {
  changedFiles,
  closedFor,
  closeSite,
  databaseNow,
  earlierUpdate,
  filesBefore,
  goBack,
  inspect,
  LIST,
  pairSettings,
  RETURN,
  readCheck,
  readUpdate,
  requireNoUpdate,
  requireSpace,
  runUpdate,
  saveSettings,
  settingPrints,
  timed,
  up,
  updateToUndo,
  writeUpdate,
} from "./update-lib.mjs";
import { applied, judge, lastLines, saveDatabase } from "./update-lib-database.mjs";

/** Restores the backup on trial and compares it with the database, as in the move. */
function checkBackup({ project, expectDocker, inUse }, file) {
  const script = fileURLToPath(new URL("./cutover-check-backup.mjs", import.meta.url));
  const { status } = spawnSync(
    process.execPath,
    [
      ...[script, "--of", "previous", "--source-project", project],
      // It asks for two project names, and uses only the first one here.
      ...["--target-project", `${project}-unused`, "--expect-docker", expectDocker],
      ...["--env-file", inUse.envFile, ...inUse.composeFiles.flatMap((name) => ["-f", name])],
      ...["--backup", file],
    ],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  if (status !== 0) throw new Error("The backup was not proved. See the message above.");
}

/** Runs migrate by itself, so that its message is seen when it fails. */
function migrate(stack) {
  up(stack, "postgres", "-d", "--wait");
  const args = ["up", "--no-deps", "--no-build", "--pull", "never"];
  const result = docker([...stack.base, ...args, "--exit-code-from", "migrate", "migrate"]);
  if (result.status !== 0) throw new Error(`migrate failed: ${lastLines(result)}`);
}

runUpdate({
  about: `Updates an install: closes the site, saves the database and the settings, migrates, and
starts the new version closed, for its test. It needs the proof of update-check.mjs. When something
goes wrong, or with Ctrl+C, it goes back to the version in use and opens the site again.
Without --apply it only checks.`,
  flags: { apply: false, acceptNoReturn: false, endPreviousReturn: false },
  extraHelp: `
  --end-previous-return       The owner accepts closing the earlier return for pending drops
  --accept-no-return          The owner accepts an update without a way back
  --apply                     Do it`,
  async main(opts) {
    const last = readUpdate(opts);
    requireNoUpdate(last);
    const { stacks, services, doors, database, from, to, images, known, held } = inspect(opts);
    requireSpace(opts, database, 2);
    const check = readCheck(opts);
    const done = applied(database);
    const kept = keptWaiting(held);
    // Before returnToClose, so a list that would run the six after a return
    // names what to leave out and does not suggest --end-previous-return.
    requireRegistry(database, known, {
      runs: check?.runs ?? [],
      kept,
      imageNames: [...migrationsOfImage(to).keys()],
    });
    const drops = pendingDrops(known, done);
    const closing = returnToClose(drops, updateToUndo(last) ?? last, opts.endPreviousReturn);
    const same =
      check?.from === from &&
      check.closing === closing &&
      (check.checkedDrops ?? []).join() === drops.join() &&
      check.to === to &&
      check.database === database.name &&
      check.applied.join() === done.join() &&
      (check.held ?? []).join() === held.join();
    if (!same)
      throw new Error(
        "These two versions were not checked on this database. Run update-check.mjs.",
      );
    if (check.reasons.length && !opts.acceptNoReturn)
      throw new Error(
        `This update cannot be undone once the site is open: ${listed(check.reasons)}. Only the owner can accept that, with --accept-no-return.`,
      );
    if (!opts.apply) {
      console.log("Would close the site, update, and start the new version closed.");
      console.log("Nothing was changed. Repeat with --apply.");
      return;
    }

    const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    const folder = path.resolve(opts.backups, `update-${stamp}`);
    mkdirSync(folder, { mode: 0o700 });
    saveSettings(opts, stacks, doors, path.join(folder, "settings"));
    let state = {
      settings: pairSettings(opts, stacks, doors),
      settingPrints: settingPrints(stacks, doors),
      beforeDrops: drops.length ? last : undefined,
      ...{ phase: "closing", opened: false, from, to, applied: done, held },
      ...{ database: { name: database.name, owner: database.owner }, folder, needs: check.needs },
      ...{ accepted: check.reasons, closedAt: new Date().toISOString() },
      ...{ images, earlier: closing ? undefined : earlierUpdate(last, from) },
      ...{ earlierPossible: check.earlierPossible },
    };
    const next = (more) => {
      state = { ...state, ...more };
      writeUpdate(opts, state);
    };
    next({});
    try {
      timed("Close the site and wait for running work", () => closeSite(opts, doors.inUse));
      // From here on nobody writes, so the backup holds everything.
      state.savedAt = new Date().toISOString();
      const backup = timed("Save the database", () => saveDatabase(database, folder));
      timed("Restore the backup on trial and compare it", () => checkBackup(opts, backup));
      // Every start gives the files of others to the app. Done now, it is not taken for a change
      // of the new version.
      if (stacks.inUse.services["data-init"])
        timed("Set the owner of the files, as every start does", () =>
          up(stacks.inUse, "data-init", "--exit-code-from", "data-init"),
        );
      const files = timed("List the names of the files", () => filesBefore(opts, stacks.next));
      if (applied(database).join() !== done.join())
        throw new Error("Migrations changed while the site was closed. Run the check again.");
      protectDrops(database, drops);
      next({ phase: "migrating", backup, beforeDrops: undefined });
      timed("Migrate", () => migrate(stacks.next));
      next({ phase: "starting" });
      timed("Start the new version, closed", () => {
        startClosed(stacks.next, services);
        if (doors.next) startClosed(doors.next);
      });
      const current = databaseNow(opts, database);
      if (!current) throw new Error("PostgreSQL is not running.");
      const migrated = applied(current);
      if (kept) {
        const wanted = [...done, ...(check.runs ?? [])].sort();
        stillWaiting(current, held);
        if (migrated.join() !== wanted.join())
          throw new Error(
            `The migrations that ran are not the ones from the check. Expected: ${listed(wanted)}. Found: ${listed(migrated)}.`,
          );
      } else if (held.length && migrated.join() !== done.join())
        throw new Error("A migration ran, and this update must run none.");
      const unexpected = judge(databaseNow(opts, database), check.needs).filter(
        (reason) => !check.reasons.includes(reason),
      );
      if (unexpected.length)
        throw new Error(`The database is not as in the check: ${listed(unexpected)}.`);
      const touched = timed("Look for changed files", () => changedFiles(opts, files));
      const tested = closedState(stacks.next, services, doors.next);
      next({ phase: "started", tested, touched });
      if (touched.length)
        console.log(
          `CHECK THIS: the new version changed ${touched.length} files from before, and no copy of them was made:\n${touched
            .slice(0, 20)
            .map((name) => `  - ${name}`)
            .join("\n")}`,
        );
      else console.log("The new version changed no file from before.");
    } catch (error) {
      console.error(`STOPPED: ${error.message}`);
      console.error("Going back to the version in use, and opening the site again.");
      await goBack(opts, state);
      throw new Error(
        `The update was not done, for the reason above. The site is open again with the version from before, after ${closedFor(state)}.`,
      );
    }
    console.log(`Backup: ${folder}`);
    console.log(`Migrations held back by ${LIST}: it keeps ${known.length} names.`);
    console.log(
      `The new version is running, and the site is still closed, for ${closedFor(state)} until now. Test it, then run update-open.mjs --apply, or ${RETURN}.`,
    );
    if (keptWaiting(held) && (check.runs ?? []).length && !check.reasons.length)
      for (const line of keptReturnLines(state.earlier, state.earlierPossible)) console.log(line);
  },
});
