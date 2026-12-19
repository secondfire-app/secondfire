import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

function sameMigration(baseDir: string, koalaDir: string, name: string): boolean {
  const baseSql = path.join(baseDir, name, "migration.sql");
  const koalaSql = path.join(koalaDir, name, "migration.sql");
  if (!existsSync(baseSql) || !existsSync(koalaSql)) return false;
  return readFileSync(baseSql, "utf8") === readFileSync(koalaSql, "utf8");
}

/**
 * Stages a combined migrations folder when the Koala pilot migrations sit beside `packages/db`
 * and are not already identical in `prisma/migrations` (for example in CI or a local checkout).
 * Matching `apps/koala-pilot/server-dockerfile.mjs`, a `koala-pilot` migration overrides one with
 * the same name in `prisma/migrations`. Returns the staged path and a cleanup function, or
 * `undefined` when `prisma/migrations` already has everything.
 */
export function stageKoalaMigrations(dbPackageDir: string):
  | {
      migrationsDir: string;
      cleanup: () => void;
    }
  | undefined {
  const baseDir = path.join(dbPackageDir, "prisma", "migrations");
  const koalaDir = path.resolve(dbPackageDir, "..", "koala-pilot", "migrations");
  if (!existsSync(baseDir) || !existsSync(koalaDir)) return undefined;

  const toOverlay = readdirSync(koalaDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !sameMigration(baseDir, koalaDir, entry.name))
    .map((entry) => entry.name);
  if (toOverlay.length === 0) return undefined;

  const staged = mkdtempSync(path.join(tmpdir(), "koala-migrations-"));
  try {
    cpSync(baseDir, staged, { recursive: true });
    for (const name of toOverlay) {
      cpSync(path.join(koalaDir, name), path.join(staged, name), { recursive: true, force: true });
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
