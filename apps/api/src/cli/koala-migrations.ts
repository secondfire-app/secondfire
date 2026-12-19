import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Stages a combined migrations folder when the Koala pilot migrations sit beside `packages/db`
 * and have not already been copied into `prisma/migrations` (for example in CI or a local checkout).
 * Returns the staged path and a cleanup function, or `undefined` when `prisma/migrations` already
 * has everything.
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

  const existing = new Set(
    readdirSync(baseDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name),
  );
  const missing = readdirSync(koalaDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !existing.has(entry.name))
    .map((entry) => entry.name);
  if (missing.length === 0) return undefined;

  const staged = mkdtempSync(path.join(tmpdir(), "koala-migrations-"));
  try {
    cpSync(baseDir, staged, { recursive: true });
    for (const name of missing) {
      cpSync(path.join(koalaDir, name), path.join(staged, name), { recursive: true });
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
