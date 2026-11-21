import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { deployMigrations } from "./database/deferred-migrations.js";
import { koalaAssertAccessCoverage } from "./koala-access-coverage.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
const refresh = "29990125050000_koala_refresh_upstream_barriers";

async function policies(admin: Client) {
  return koalaCanonicalPolicies(
    (
      await admin.query(`SELECT tablename,policyname,cmd,permissive,roles,qual,with_check
      FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname`)
    ).rows,
  );
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "upgrades 0ff40d869 with the same restrictive policies as a fresh November 21 installation",
  async () => {
    const old = mkdtempSync(join(tmpdir(), "koala-upstream-nov21-"));
    const cleanup: (() => Promise<void>)[] = [];
    try {
      cpSync(join(migrations, "migration_lock.toml"), join(old, "migration_lock.toml"));
      const names = readdirSync(migrations, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((name) => name < "20261230130400" || (name.startsWith("2999") && name < refresh))
        .sort();
      const hash = createHash("sha256");
      for (const name of names) {
        cpSync(join(migrations, name), join(old, name), { recursive: true });
        hash
          .update(name)
          .update("\0")
          .update(readFileSync(join(old, name, "migration.sql")))
          .update("\0");
      }
      // Exact migration names and bytes at the fork head used by this merge.
      expect(names).toHaveLength(435);
      expect(hash.digest("hex")).toBe(
        "cd2eb47a5288eea71131006a23f67a3ce9c83652ec7fc575cbb077dd303dae9e",
      );

      const fresh = await createIsolatedKoalaDatabase();
      cleanup.unshift(fresh.drop);
      const freshAdmin = new Client({ connectionString: fresh.migrationUrl });
      await freshAdmin.connect();
      cleanup.unshift(() => freshAdmin.end());
      const upgraded = await createIsolatedKoalaDatabase(old);
      cleanup.unshift(upgraded.drop);
      const admin = new Client({ connectionString: upgraded.migrationUrl });
      await admin.connect();
      cleanup.unshift(() => admin.end());
      expect(
        (await admin.query("SELECT to_regclass('public.native_calendar_requests') AS t")).rows[0].t,
      ).toBeNull();
      const deploy = () =>
        deployMigrations({
          migrationUrl: upgraded.migrationUrl,
          migrationsDir: migrations,
          dbPackageDir,
        });
      await deploy();
      await deploy();
      const applied = (
        await admin.query(
          "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY 1",
        )
      ).rows
        .map((row) => row.migration_name)
        .sort();
      const available = readdirSync(migrations, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      expect(applied).toEqual(available);
      expect(
        (
          await admin.query(
            "SELECT count(*)::int AS n FROM _prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL",
          )
        ).rows[0].n,
      ).toBe(0);
      expect(await policies(admin)).toEqual(await policies(freshAdmin));
      const runtime = createDb(upgraded.runtimeUrl, { encryptContent: false });
      cleanup.unshift(() => runtime.pool.end());
      await koalaAssertAccessCoverage(runtime.prisma);
      expect(
        (
          await admin.query(
            "SELECT has_function_privilege('rakazo_app','public.koala_refresh_barriers(text[])','EXECUTE') AS allowed",
          )
        ).rows[0].allowed,
      ).toBe(false);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(old, { recursive: true, force: true });
    }
  },
  300_000,
);
