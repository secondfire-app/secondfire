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
const refresh = "29990138000000_koala_refresh_organization_barriers";
const incoming = new Set([
  "20270101000400_free_byok_tiers",
  "20270101100000_bot_access",
  "20270102120000_organization_mcp_servers",
  "20270102130000_organization_app_connections",
  "20270102140000_multiple_organization_app_accounts",
  "20270102140000_organization_model_connections",
  "20270102140000_organization_vault",
  "20270102150000_organization_login_session",
  "20270102150000_organization_model_selection",
  "20270103120000_organization_skills_plugins",
  refresh,
  // Koala fork, 02/12/2026: versions and approvals of procedures shared with the organization.
  "29990139000000_koala_organization_procedures",
]);

function copyInstalledHistory(destination: string) {
  cpSync(join(migrations, "migration_lock.toml"), join(destination, "migration_lock.toml"));
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !incoming.has(entry.name))
    .map((entry) => entry.name)
    .sort();
  const hash = createHash("sha256");
  for (const name of names) {
    cpSync(join(migrations, name), join(destination, name), { recursive: true });
    hash
      .update(name)
      .update("\0")
      .update(readFileSync(join(destination, name, "migration.sql")))
      .update("\0");
  }
  // Names and SQL bytes of the installed a0d7b632f base, including all earlier Koala scans.
  expect(names).toHaveLength(482);
  expect(hash.digest("hex")).toBe(
    "5d5bf9eca9a2aaa5f0e841d3e5cc05834012506506f7e6ebba2b53a7e31bb6f6",
  );
}

async function policies(admin: Client) {
  return koalaCanonicalPolicies(
    (
      await admin.query(`SELECT tablename,policyname,cmd,permissive,roles,qual,with_check
        FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname`)
    ).rows,
  );
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "upgrades the installed November 26 base with the same access barriers as a fresh installation",
  async () => {
    const old = mkdtempSync(join(tmpdir(), "koala-server-nov27-"));
    const cleanup: (() => Promise<void>)[] = [];
    try {
      copyInstalledHistory(old);
      const upgraded = await createIsolatedKoalaDatabase(old);
      cleanup.unshift(upgraded.drop);
      const admin = new Client({ connectionString: upgraded.migrationUrl });
      await admin.connect();
      cleanup.unshift(() => admin.end());
      const runtime = createDb(upgraded.runtimeUrl, { encryptContent: false });
      cleanup.unshift(() => runtime.pool.end());
      await koalaAssertAccessCoverage(runtime.prisma);

      const deploy = () =>
        deployMigrations({
          migrationUrl: upgraded.migrationUrl,
          migrationsDir: migrations,
          dbPackageDir,
        });
      await deploy();
      await deploy();
      // Earlier 2999 migrations are already applied and cannot protect new upstream tables.
      await koalaAssertAccessCoverage(runtime.prisma);

      const fresh = await createIsolatedKoalaDatabase();
      cleanup.unshift(fresh.drop);
      const freshAdmin = new Client({ connectionString: fresh.migrationUrl });
      await freshAdmin.connect();
      cleanup.unshift(() => freshAdmin.end());
      expect(await policies(admin)).toEqual(await policies(freshAdmin));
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
