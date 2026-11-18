import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, escapeIdentifier } from "pg";
import { provisionRuntimeRole } from "./database/database-access.js";
import { deployMigrations } from "./database/deferred-migrations.js";

/** DDL and dense fixtures never touch the database used by the rest of the test suite. */
export async function createKoalaChatsTestDatabase(
  options: { beforeChats?: (migrationUrl: string) => Promise<void> } = {},
) {
  const migrationUrl = process.env.DATABASE_MIGRATION_URL;
  const runtimeUrl = process.env.DATABASE_URL;
  if (!migrationUrl || !runtimeUrl) throw new Error("Both test database roles are required");
  const name = `koala_chats_test_${randomUUID().replaceAll("-", "")}`;
  const adminUrl = new URL(migrationUrl);
  adminUrl.pathname = "/postgres";
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${escapeIdentifier(name)}`);
  const owned = new URL(migrationUrl);
  const restricted = new URL(runtimeUrl);
  owned.pathname = `/${name}`;
  restricted.pathname = `/${name}`;
  const cleanup = async () => {
    await admin.query(`DROP DATABASE IF EXISTS ${escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  };
  try {
    if (options.beforeChats) {
      const oldMigrations = mkdtempSync(join(tmpdir(), "koala-chats-before-"));
      try {
        cpSync(fileURLToPath(new URL("../prisma/migrations", import.meta.url)), oldMigrations, {
          recursive: true,
          filter: (source) =>
            !/^2999/.test(basename(source)) || basename(source) < "29990117000000",
        });
        await deployMigrations({
          migrationUrl: owned.toString(),
          dbPackageDir: fileURLToPath(new URL("..", import.meta.url)),
          migrationsDir: oldMigrations,
        });
        await options.beforeChats(owned.toString());
      } finally {
        rmSync(oldMigrations, { recursive: true, force: true });
      }
    }
    await deployMigrations({
      migrationUrl: owned.toString(),
      dbPackageDir: fileURLToPath(new URL("..", import.meta.url)),
    });
    const provisioned = await provisionRuntimeRole(owned.toString(), restricted.toString());
    if (provisioned.warning) throw new Error(provisioned.warning);
    return { migrationUrl: owned.toString(), runtimeUrl: restricted.toString(), cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
