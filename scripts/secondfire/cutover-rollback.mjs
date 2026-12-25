#!/usr/bin/env node
// Goes back to the previous version without copying anything.
import {
  assertStopped,
  assertUnused,
  botComputers,
  closedState,
  containers,
  hasDatabase,
  listVolumes,
  loadStack,
  newRecord,
  PROJECT_LABEL,
  pauseProject,
  readRecord,
  removeComputers,
  requireCopied,
  runDocker,
  runScript,
  servicesToStart,
  startClosed,
  stopProject,
  writeRecord,
} from "./cutover-lib.mjs";
import {
  databaseBefore,
  databaseInUse,
  forgetComputers,
  requireDatabase,
} from "./cutover-lib-database.mjs";
import {
  checkAddresses,
  describeDoor,
  findPreviousDoor,
  loadFrontDoor,
  putDoorBack,
  readFrontDoor,
} from "./cutover-lib-door.mjs";

runScript({
  about: `Goes back to the previous version. Pass its environment file and its Compose files.
The site stays closed; cutover-open.mjs opens it. Without --apply it only checks.

  --mode before-reopen   The site never opened on the new project: starts the previous project
                         on its own volumes, which nothing has changed, and puts its front door
                         back, stopped.
  --mode after-reopen    People already used the new project: starts the version you pass on the
                         new project's volumes, so nothing they wrote is lost or copied.
                         For the previous version, reverse the database first.`,
  options: { apply: false, mode: "" },
  extraHelp:
    "\n  --mode <mode>               before-reopen or after-reopen (required)\n  --apply                     Do it",
  main(opts) {
    if (!["before-reopen", "after-reopen"].includes(opts.mode))
      throw new Error("Pass --mode before-reopen or --mode after-reopen.");
    const after = opts.mode === "after-reopen";
    const project = after ? opts.targetProject : opts.sourceProject;
    const record = readRecord(opts);
    if (after && !record?.opened)
      throw new Error(
        `The site was never opened on "${opts.targetProject}". Use --mode before-reopen.`,
      );
    if (!after && record?.opened)
      throw new Error(
        `The site was opened on "${opts.targetProject}": going back to the previous volumes would lose what people wrote. Use --mode after-reopen.`,
      );
    if (after) requireCopied(opts, record);
    if (readRecord(opts, opts.sourceProject))
      throw new Error(`"${opts.sourceProject}" is the target of a cutover. Are the names swapped?`);

    const stack = loadStack(opts.composeFiles, opts.envFile, project);
    const target = after ? stack : loadStack(opts.composeFiles, opts.envFile, opts.targetProject);
    const services = servicesToStart(opts, stack, record);
    // Before reopening, the new front door only has to go away.
    const door = after ? loadFrontDoor(opts, stack) : readFrontDoor(opts);
    const oldDoor = after ? undefined : findPreviousDoor(opts, record, door);
    const existing = listVolumes();
    const names = ({ volumes }) =>
      Object.values(volumes)
        .map(({ name }) => name)
        .filter((name) => existing.includes(name));
    if (!hasDatabase(opts, names(stack)))
      throw new Error(
        `No volume of "${project}" holds a PostgreSQL database. Nothing was started.`,
      );
    if (after) assertStopped(opts.sourceProject);
    const computers = botComputers(names(target));
    const leaving = [
      ...computers,
      ...(door ? containers([`label=${PROJECT_LABEL}=${door.project}`], true) : []),
    ].map(({ id }) => id);
    checkAddresses(stack, { stopping: opts.targetProject, leaving });
    const database = after ? record.database : databaseBefore(opts, record);
    requireDatabase(stack, database);

    if (!opts.apply) {
      for (const { name } of computers) console.log(`Would remove bot computer ${name}`);
      console.log(`Would stop "${opts.targetProject}" and start "${project}", closed.`);
      console.log("Nothing was changed. Repeat with --apply.");
      return;
    }
    // Without a record the previous front door may still be running, with the site open.
    const previous = oldDoor && (record?.door ?? describeDoor(opts, record, oldDoor));
    // Written first: from here on the last thing that was tested does not run any more.
    const next = { ...(record ?? newRecord(opts)), database, ...(previous && { door: previous }) };
    writeRecord(opts, { ...next, phase: after ? "restarting" : "returning" });
    if (oldDoor) runDocker(["stop", oldDoor.Id]);
    if (door) stopProject(door);
    // First what can turn on a computer, then the computers, then the networks they are on.
    pauseProject(target);
    assertStopped(opts.targetProject);
    removeComputers(names(target));
    stopProject(target);
    assertUnused(names(target));
    checkAddresses(stack);
    if (!after) pauseProject(stack);
    startClosed(stack, services);
    // The worker is there, but off.
    forgetComputers(databaseInUse(project, { stopped: true }));
    if (after && door) startClosed(door);
    if (oldDoor) putDoorBack(previous);
    const tested = closedState(stack, services, after ? door : undefined);
    writeRecord(opts, { ...next, phase: after ? "started" : "returned", tested });
    console.log(`"${project}" is running with the version you passed. The site is still closed.`);
  },
});
