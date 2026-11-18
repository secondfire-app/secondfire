import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Client, escapeIdentifier } from "pg";
import { provisionRuntimeRole } from "./database/database-access.js";
import { deployMigrations } from "./database/deferred-migrations.js";

const PREFIX = "koala_access_isolated_";

function withDatabase(url: string, name: string) {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

/**
 * A migrated database of its own for a fork suite that creates tables, policies or dense rows.
 * The shared verification database never sees those objects, their rows or their planner
 * statistics; dropping the database removes everything, including after a failed test.
 */
export async function createIsolatedKoalaDatabase(migrationsDir?: string) {
  const sharedMigrationUrl = process.env.DATABASE_MIGRATION_URL;
  const sharedRuntimeUrl = process.env.DATABASE_URL;
  if (!sharedMigrationUrl || !sharedRuntimeUrl)
    throw new Error("Isolated Koala database needs DATABASE_MIGRATION_URL and DATABASE_URL");
  const name = `${PREFIX}${randomUUID().replaceAll("-", "")}`;
  const migrationUrl = withDatabase(sharedMigrationUrl, name);
  const runtimeUrl = withDatabase(sharedRuntimeUrl, name);
  const admin = async (statement: string) => {
    const client = new Client({ connectionString: sharedMigrationUrl });
    await client.connect();
    try {
      await client.query(statement);
    } finally {
      await client.end();
    }
  };
  const drop = () => admin(`DROP DATABASE IF EXISTS ${escapeIdentifier(name)} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${escapeIdentifier(name)}`);
  try {
    await deployMigrations({
      migrationUrl,
      migrationsDir,
      dbPackageDir: fileURLToPath(new URL("..", import.meta.url)),
    });
    const { warning } = await provisionRuntimeRole(migrationUrl, runtimeUrl);
    if (warning) throw new Error(`Isolated Koala database runtime login: ${warning}`);
  } catch (error) {
    await drop();
    throw error;
  }
  return { name, migrationUrl, runtimeUrl, drop };
}
