#!/usr/bin/env node
import { loadStack, projectOf, runScript } from "./cutover-lib.mjs";
// Prints the owner and the name of the database that api and worker use now.
import {
  databaseInUse,
  environmentsInUse,
  requireDatabase,
  requireOwner,
} from "./cutover-lib-database.mjs";
import { requireStore } from "./cutover-lib-files.mjs";

runScript({
  about: `Reads the database in use from the running api and worker, and checks that the files you
pass name the same one. Changes nothing, and prints only names.`,
  options: { of: "" },
  extraHelp:
    "\n  --of <project>              previous or new: the project that is running (required)",
  main(opts) {
    const project = projectOf(opts);
    const inUse = databaseInUse(project);
    const stack = loadStack(opts.composeFiles, opts.envFile, project);
    requireDatabase(stack, inUse);
    requireStore(stack, environmentsInUse(project));
    requireOwner(inUse);
    if (inUse.madeWith !== inUse.name)
      console.log(
        `Note: the PostgreSQL container was made with another database name, "${inUse.madeWith}". Never read the name there.`,
      );
    console.log(`DB_OWNER=${inUse.owner}\nDB_NAME=${inUse.name}`);
  },
});
