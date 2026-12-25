import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

function sameMigration(baseDir: string, secondfireDir: string, name: string): boolean {
  const baseSql = path.join(baseDir, name, "migration.sql");
  const secondfireSql = path.join(secondfireDir, name, "migration.sql");
  if (!existsSync(baseSql) || !existsSync(secondfireSql)) return false;
  return readFileSync(baseSql, "utf8") === readFileSync(secondfireSql, "utf8");
}

/**
 * Stages a combined migrations folder when the Secondfire migrations sit beside `packages/db`
 * and are not already identical in `prisma/migrations` (for example in CI or a local checkout).
 * Matching `apps/secondfire/server-dockerfile.mjs`, a `secondfire` migration overrides one with
 * the same name in `prisma/migrations`. Returns the staged path and a cleanup function, or
 * `undefined` when `prisma/migrations` already has everything.
 */
export function stageSecondfireMigrations(dbPackageDir: string):
  | {
      migrationsDir: string;
      cleanup: () => void;
    }
  | undefined {
  const baseDir = path.join(dbPackageDir, "prisma", "migrations");
  const secondfireDir = path.resolve(dbPackageDir, "..", "secondfire", "migrations");
  if (!existsSync(baseDir) || !existsSync(secondfireDir)) return undefined;

  const toOverlay = readdirSync(secondfireDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !sameMigration(baseDir, secondfireDir, entry.name))
    .map((entry) => entry.name);
  if (toOverlay.length === 0) return undefined;

  const staged = mkdtempSync(path.join(tmpdir(), "secondfire-migrations-"));
  try {
    cpSync(baseDir, staged, { recursive: true });
    for (const name of toOverlay) {
      cpSync(path.join(secondfireDir, name), path.join(staged, name), {
        recursive: true,
        force: true,
      });
    }
  } catch (error) {
    rmSync(staged, { recursive: true, force: true });
    throw error;
  }
  return {
    migrationsDir: staged,
    cleanup: () => rmSync(staged, { recursive: true, force: true }),
  };
}
