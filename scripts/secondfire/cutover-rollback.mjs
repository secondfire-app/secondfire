#!/usr/bin/env node
// Goes back to the previous version without copying anything.
import {
  assertStopped,
  assertUnused,
  botComputers,
  hasDatabase,
  listVolumes,
  loadFrontDoor,
  loadStack,
  readRecord,
  removeComputers,
  requireCopied,
  runScript,
  startClosed,
  stopProject,
  writeRecord,
} from "./cutover-lib.mjs";

runScript({
  about: `Goes back to the previous version. Pass its environment file and its Compose files.
The site stays closed; cutover-open.mjs opens it. Without --apply it only checks.

  --mode before-reopen   The site never opened on the new project: starts the previous project
                         on its own volumes, which nothing has changed.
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
    const door = loadFrontDoor(opts, project);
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

    if (!opts.apply) {
      for (const { name } of computers) console.log(`Would remove bot computer ${name}`);
      console.log(`Would stop "${opts.targetProject}" and start "${project}", closed.`);
      console.log("Nothing was changed. Repeat with --apply.");
      return;
    }
    stopProject(target);
    assertStopped(opts.targetProject);
    removeComputers(computers);
    assertUnused(names(target));
    // The previous project can write from here on, so a copy is out of date.
    if (!after)
      writeRecord(opts, {
        ...(record ?? { source: opts.sourceProject, opened: false, volumes: [], setAside: [] }),
        phase: "returned",
      });
    startClosed(stack);
    if (door) startClosed(door);
    console.log(`"${project}" is running with the version you passed. The site is still closed.`);
  },
});
