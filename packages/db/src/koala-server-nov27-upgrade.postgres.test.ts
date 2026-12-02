import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { deployMigrations } from "./database/deferred-migrations.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { koalaAssertAccessCoverage } from "./koala-access-coverage.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";
import { seedKoalaPracticeCompany } from "./koala-practices.test-support.js";
import { listKoalaProcedureVersions, restoreKoalaProcedureVersion } from "./koala-procedures.js";
import { withOriginalOrganizationSharing } from "./spaces/organization-items.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
const refresh = "29990138000000_koala_refresh_organization_barriers";
const frozenFiles = "29990140000000_koala_shared_procedure_files";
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
  frozenFiles,
  "29990141000000_koala_procedure_attachment_versions",
  "29990142000000_koala_organization_practice_model",
  "29990143000000_koala_model_role_company_funding",
  "29990144000000_koala_chat_audience",
  "29990145000000_koala_operational_delegations",
  "29990146000000_koala_resource_permissions",
  "29990147000000_koala_isolated_computers",
  "29990148000000_koala_shared_knowledge",
  "29990149000000_koala_permission_changes",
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

      const deploy = (migrationsDir = migrations) =>
        deployMigrations({
          migrationUrl: upgraded.migrationUrl,
          migrationsDir,
          dbPackageDir,
        });
      for (const name of incoming) {
        if (name !== frozenFiles && name !== "29990141000000_koala_procedure_attachment_versions")
          cpSync(join(migrations, name), join(old, name), { recursive: true });
      }
      await deploy(old);
      const company = await seedKoalaPracticeCompany(runtime.prisma, "allegati-storici");
      const owner = { spaceId: company.spaceId, userId: company.people.owner };
      await runAsSystem("test fixture: organization administrator", () =>
        runtime.prisma.member.updateMany({
          where: { userId: owner.userId, organizationId: company.organizationId },
          data: { role: "admin" },
        }),
      );
      const files = { "istruzioni.md": "Riferimento inventato già presente." };
      const skill = await runAsTenant(owner, () =>
        runtime.prisma.agentSkill.create({
          data: {
            name: "storica",
            description: "Procedura storica",
            content: "Primo testo.",
            organizationId: company.organizationId,
            files,
            source: "user",
          },
        }),
      );
      await deploy();
      await deploy();
      const readFiles = () =>
        runtime.prisma.agentSkill.findUniqueOrThrow({
          where: { id: skill.id },
          select: { files: true },
        });
      await runAsTenant({ spaceId: company.spaceId, userId: company.people.memberA }, async () => {
        expect(await readFiles()).toEqual({ files });
      });
      for (const scope of [{ ...owner, workPractices: [] }]) {
        await expect(
          runAsTenant(scope, () =>
            runtime.prisma.agentSkill.update({
              where: { id: skill.id },
              data: { files: { "istruzioni.md": "Altra istruzione." } },
            }),
          ),
        ).rejects.toThrow(/approval of the owner or an administrator/);
      }
      await runAsTenant(owner, async () => {
        const [original] = await withOriginalOrganizationSharing(true, () =>
          listKoalaProcedureVersions(runtime.prisma, owner, skill.id),
        );
        await runtime.prisma.agentSkill.update({
          where: { id: skill.id },
          data: { content: "Secondo testo.", files: { "nuovo.md": "Nuova istruzione." } },
        });
        const [changed] = await withOriginalOrganizationSharing(true, () =>
          listKoalaProcedureVersions(runtime.prisma, owner, skill.id),
        );
        expect(changed).toMatchObject({
          content: "Secondo testo.",
          files: { "nuovo.md": "Nuova istruzione." },
        });
        expect(changed!.contentSha256).not.toEqual(original!.contentSha256);
        await restoreKoalaProcedureVersion(runtime.prisma, original!.id, "app");
        expect(
          await runtime.prisma.agentSkill.findUniqueOrThrow({
            where: { id: skill.id },
            select: { content: true, files: true },
          }),
        ).toEqual({ content: "Primo testo.", files });
      });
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
