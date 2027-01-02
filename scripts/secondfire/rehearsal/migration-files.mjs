import { readdirSync, readFileSync } from "node:fs";

// Use the same SQL, including the Secondfire overlays, on the standalone and Compose databases.
export function migrationFiles() {
  const folders = new Map();
  for (const root of ["packages/db/prisma/migrations", "packages/secondfire/migrations"]) {
    for (const dir of readdirSync(root, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      folders.set(dir.name, `${root}/${dir.name}/migration.sql`);
    }
  }
  const history = (name) => `INSERT INTO _prisma_migrations VALUES ('${name}',null,now());`;
  const apply = (order) =>
    order
      .map((name) => {
        const path = folders.get(name);
        const sql = readFileSync(path, "utf8");
        // One simple-query message per migration, including CREATE INDEX CONCURRENTLY.
        return `SELECT $rehearsal$${sql}$rehearsal$\n\\gexec\n${history(name)}`;
      })
      .join("\n");
  const install = (order) =>
    `CREATE TABLE _prisma_migrations(migration_name text, rolled_back_at timestamptz, finished_at timestamptz);\n${apply(order)}`;

  return { folders, apply, install, history };
}
