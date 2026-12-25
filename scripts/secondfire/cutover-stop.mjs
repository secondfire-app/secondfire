#!/usr/bin/env node
// Stops the previous project and frees what the new one needs: volumes, networks and names.
import {
  assertStopped,
  botComputers,
  listVolumes,
  loadStack,
  newRecord,
  pauseProject,
  readRecord,
  removeComputers,
  runScript,
  servicesToStart,
  stopProject,
  writeRecord,
} from "./cutover-lib.mjs";
import { databaseBefore, requireDatabase } from "./cutover-lib-database.mjs";
import {
  checkAddresses,
  describeDoor,
  findPreviousDoor,
  loadFrontDoor,
  setDoorAside,
} from "./cutover-lib-door.mjs";
import { describeAhead, readAhead } from "./cutover-lib-volumes.mjs";

runScript({
  about: `Stops the previous project, sets its front door aside, and removes the containers of this
installation's bot computers. No volume is touched, and the front door is not removed.
Without --apply it only checks and shows the plan.`,
  options: { apply: false },
  extraHelp: "\n  --apply                     Do it",
  main(opts) {
    const source = loadStack(opts.composeFiles, opts.envFile, opts.sourceProject);
    const target = loadStack(opts.composeFiles, opts.envFile, opts.targetProject);
    const newDoor = loadFrontDoor(opts, target);
    const record = readRecord(opts);
    if (record?.opened)
      throw new Error(
        `The site was already opened on "${opts.targetProject}". The previous project must stay as it is.`,
      );
    if (readRecord(opts, opts.sourceProject))
      throw new Error(`"${opts.sourceProject}" is the target of a cutover. Are the names swapped?`);
    const services = servicesToStart(opts, target, record);
    const oldDoor = findPreviousDoor(opts, record, newDoor);
    const existing = listVolumes();
    const volumes = Object.values(source.volumes).map(({ name }) => name);
    const used = volumes.filter((name) => existing.includes(name));
    const computers = botComputers(used);
    const leaving = [...computers.map(({ id }) => id), ...(oldDoor ? [oldDoor.Id] : [])];
    const freed = checkAddresses(target, { stopping: opts.sourceProject, leaving });
    // The settings may have changed since the preflight, and the migration comes next.
    const database = databaseBefore(opts, record);
    requireDatabase(target, database);

    console.log(describeAhead(readAhead(opts)));
    if (!opts.apply) {
      if (oldDoor) console.log(`Would set the front door ${opts.previousDoor} aside`);
      for (const { name } of computers) console.log(`Would remove bot computer ${name}`);
      console.log(`The new project will run: ${services.join(", ")}`);
      console.log(`Would stop "${opts.sourceProject}" and free: ${freed.join(", ") || "nothing"}`);
      console.log("Nothing was changed. Repeat with --apply.");
      return;
    }
    const door = oldDoor && describeDoor(opts, record, oldDoor);
    // Repeated after the copy, it finds nothing to stop but a bot computer: the copy stays valid.
    const copied = ["copied", "starting", "started"].includes(record?.phase);
    const next = { ...(record ?? newRecord(opts)), database, door, keepOff: opts.keepOff };
    // Written first: it is what puts the front door back.
    const phase = copied ? record.phase : "stopping";
    writeRecord(opts, { ...next, phase }, "cutover-stop.mjs --apply");
    if (door) setDoorAside(opts, door);
    // First what can turn on a computer, then the computers, then the networks they are on.
    pauseProject(source);
    assertStopped(opts.sourceProject);
    removeComputers(used);
    stopProject(source);
    checkAddresses(target);
    if (!copied) writeRecord(opts, { ...next, phase: "stopped" });
    console.log(`"${opts.sourceProject}" is stopped. Its volumes were not changed.`);
  },
});
