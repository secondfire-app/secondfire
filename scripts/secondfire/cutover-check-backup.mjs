#!/usr/bin/env node
// Restores a backup on trial and compares it with the database that api and worker use.
import { spawnSync } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { containers, PROJECT_LABEL, projectOf, runDocker, runScript } from "./cutover-lib.mjs";
import { databaseInUse, query } from "./cutover-lib-database.mjs";

const TRIAL = "restore_trial";

/** Rows of every table, by name. */
function counts(database) {
  const tables = query(
    database,
    `SELECT format('SELECT %L, count(*) FROM %I.%I', n.nspname || '.' || c.relname, n.nspname, c.relname)
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relkind = 'r' AND c.relpersistence <> 't'
       AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'`,
  );
  if (!tables.length) throw new Error(`The database "${database.name}" holds no table.`);
  return new Map(
    query(database, `${tables.join(" UNION ALL ")};`).map((line) => {
      const at = line.lastIndexOf("|");
      return [line.slice(0, at), Number(line.slice(at + 1))];
    }),
  );
}

function restore({ postgres, owner }, file) {
  const input = openSync(file, "r");
  try {
    const args = ["exec", "-i", postgres, "pg_restore", "-U", owner, "-d", TRIAL];
    const result = spawnSync("docker", [...args, "--exit-on-error"], {
      encoding: "utf8",
      stdio: [input, "ignore", "pipe"],
    });
    if (result.status !== 0)
      throw new Error(`The backup cannot be restored: ${result.stderr.trim()}`);
  } finally {
    closeSync(input);
  }
}

runScript({
  about: `Restores a backup into a new empty database, "${TRIAL}", counts the rows of every table
there and in the database that api and worker use, and removes "${TRIAL}". Run it with the site
closed. It finds the database in use by itself, so the backup of another one does not pass.`,
  options: { of: "", backup: "" },
  extraHelp: `
  --of <project>              previous or new: the project the backup is of (required)
  --backup <file>             File that pg_dump -Fc wrote (required)`,
  main(opts) {
    if (!opts.backup) throw new Error("Pass --backup <file>.");
    const project = projectOf(opts);
    const inUse = databaseInUse(project, { stopped: true });
    const writing = containers([`label=${PROJECT_LABEL}=${project}`]).filter(({ service }) =>
      ["api", "worker"].includes(service),
    );
    if (writing.length)
      throw new Error(
        `Still running: ${writing.map(({ name }) => name).join(", ")}. Close the site first: what they write would not be in the backup.`,
      );
    const trial = { ...inUse, name: TRIAL };
    const [exists] = query(inUse, `SELECT count(*) FROM pg_database WHERE datname = '${TRIAL}'`);
    if (exists !== "0")
      throw new Error(
        `A database "${TRIAL}" already exists, perhaps from a check that was interrupted. Remove it with dropdb, then repeat.`,
      );
    const inside = ["exec", inUse.postgres];
    runDocker([...inside, "createdb", "-U", inUse.owner, "-T", "template0", TRIAL]);
    try {
      restore(inUse, opts.backup);
      const live = counts(inUse);
      const copy = counts(trial);
      const other = [...new Set([...live.keys(), ...copy.keys()])]
        .filter((table) => live.get(table) !== copy.get(table))
        .map((table) => `${table} ${live.get(table) ?? "absent"}/${copy.get(table) ?? "absent"}`);
      if (other.length)
        throw new Error(
          `This is not a backup of the database in use, "${inUse.name}". Rows in use/in the backup: ${other.slice(0, 5).join(", ")}${other.length > 5 ? ` and ${other.length - 5} more tables` : ""}.`,
        );
      const rows = [...live.values()].reduce((sum, count) => sum + count, 0);
      console.log(
        `The backup holds the database in use, "${inUse.name}": ${live.size} tables, ${rows} rows.`,
      );
    } finally {
      runDocker([...inside, "dropdb", "-U", inUse.owner, TRIAL]);
    }
  },
});
