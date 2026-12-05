import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { deployMigrations } from "./database/deferred-migrations.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { koalaAssertAccessCoverage } from "./koala-access-coverage.js";
import {
  createIsolatedKoalaDatabase,
  OFFICIAL_GIRO_13_MIGRATIONS,
} from "./koala-access-isolated-database.test-support.js";
import { createKoalaChatsService } from "./koala-chats-service.js";
import {
  seedHistoricalGuests,
  verifyHistoricalAppointments,
  verifyHistoricalGuests,
} from "./koala-guest-invitations-upgrade.test-support.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";
import { seedKoalaPracticeCompany } from "./koala-practices.test-support.js";
import { listKoalaProcedureVersions, restoreKoalaProcedureVersion } from "./koala-procedures.js";
import { withOriginalOrganizationSharing } from "./spaces/organization-items.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
const refresh = "29990138000000_koala_refresh_organization_barriers";
const frozenFiles = "29990140000000_koala_shared_procedure_files";
const incoming = new Set([
  ...OFFICIAL_GIRO_13_MIGRATIONS,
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
  "20270114120000_routine_event_contains",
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
  "29990150000000_koala_installation_proposals",
  "29990151000000_koala_practice_model_duty",
  "29990152000000_koala_company_compatible_models",
  "29990153000000_koala_guest_and_proposal_readers",
  "29990154000000_koala_named_model_grants",
  "29990155000000_koala_model_creation_and_installation_visibility",
  "29990156000000_koala_company_voice",
  "29990157000000_koala_levels_checks_and_practice_attachments",
  "29990158000000_koala_writer_company_model",
  "29990159000000_koala_chat_internal_audience",
  "29990160000000_koala_legacy_guest_invitations",
  "29990161000000_koala_claimed_space_files",
  "29990162000000_koala_page_revision_model",
  "29990163000000_koala_internal_appointments",
  "29990164000000_koala_guest_review_policies",
  "29990165000000_koala_organization_credential_barriers",
  "29990166000000_koala_mcp_login_row_security",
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
      const legacy = {
        space: "ufficio-archivio",
        person: "persona-archivio",
        bot: "agente-archivio",
      };
      await admin.query(
        `INSERT INTO "user" (id,name,email,"updatedAt") VALUES($1,'Anna','annaprova@example.test',now())`,
        [legacy.person],
      );
      await admin.query(
        `INSERT INTO organization(id,name,slug,"createdAt") VALUES($1,$1,$1,now())`,
        [legacy.space],
      );
      await admin.query(
        `INSERT INTO spaces(id,"organizationId",name,"isDefault") VALUES($1,$1,'Ufficio inventato',true)`,
        [legacy.space],
      );
      await admin.query(
        `INSERT INTO member(id,"organizationId","userId",role,"createdAt") VALUES('m-archivio',$1,$2,'owner',now())`,
        [legacy.space, legacy.person],
      );
      await admin.query(
        `INSERT INTO space_members(id,"spaceId","organizationId","userId",role,"createdAt") VALUES('sm-archivio',$1,$1,$2,'owner',now()) ON CONFLICT ("spaceId","userId") DO UPDATE SET role='owner'`,
        [legacy.space, legacy.person],
      );
      await admin.query(
        `INSERT INTO bots(id,"spaceId","userId",name,color,"updatedAt") VALUES($1,$2,$3,'Agente','blue',now())`,
        [legacy.bot, legacy.space, legacy.person],
      );
      const diskId = "disco-inventato";
      const archive = mkdtempSync(join(tmpdir(), "koala-disco-storico-inventato-"));
      cleanup.push(async () => rmSync(archive, { recursive: true, force: true }));
      const known = "allegato-inventato";
      for (const path of [known, "senza-origine-1", "senza-origine-2"])
        writeFileSync(join(archive, path), "Dati inventati " + path);
      const originalDigest = () =>
        createHash("sha256")
          .update(
            readdirSync(archive)
              .sort()
              .map((path) =>
                createHash("sha256")
                  .update(readFileSync(join(archive, path)))
                  .digest("hex"),
              )
              .join(""),
          )
          .digest("hex");
      const before = originalDigest();
      await admin.query(
        `INSERT INTO computers (id,"spaceId","userId",scope,"scopeKey","homeKey",kind,"updatedAt") VALUES($1,$2,$3,'team',$1,$1,'fake',now())`,
        [diskId, legacy.space, legacy.person],
      );
      await runAsTenant(
        { spaceId: legacy.space, userId: legacy.person },
        () =>
          runtime.prisma.$executeRaw`UPDATE bots SET "computerId"=${diskId} WHERE id=${legacy.bot}`,
      );
      const attachmentDigest = createHash("sha256")
        .update(readFileSync(join(archive, known)))
        .digest("hex");
      await admin.query(
        `INSERT INTO artifacts(id,"spaceId","userId",name,"mimeType",size,hash,"storageKey") VALUES
        ($1,$2,$3,'Allegato inventato','text/plain',$4,$5,'prova-storica')`,
        [
          known,
          legacy.space,
          legacy.person,
          readFileSync(join(archive, known)).length,
          attachmentDigest,
        ],
      );
      const namedModels = "29990154000000_koala_named_model_grants";
      for (const name of incoming) {
        if (
          name !== frozenFiles &&
          name < namedModels &&
          name !== "29990141000000_koala_procedure_attachment_versions"
        )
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
      await admin.query(
        'INSERT INTO organization_model_connections (id,"organizationId",provider,"modelId","enabledModelIds",label,"secretId",ciphertext) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          "modello-storico",
          legacy.space,
          "local",
          "A",
          ["B"],
          "Chiave storica",
          "fittizio",
          "dato-inventato",
        ],
      );
      await admin.query("INSERT INTO koala_level_resources VALUES ($1,'model','modello-storico')", [
        legacy.space,
      ]);
      await admin.query(
        "INSERT INTO koala_level_grants VALUES ($1,'model','modello-storico','person',$2)",
        [legacy.space, legacy.person],
      );
      await admin.query(
        `INSERT INTO user_model_credentials (id,"userId",provider,label,"secretId","updatedAt")
        VALUES ('modello-personale-storico',$1,'prova','Modello personale inventato','fittizio',now())`,
        [legacy.person],
      );
      await admin.query(
        `INSERT INTO koala_memory_writer_settings ("spaceId",enabled,"modelUserId","updatedByUserId")
        VALUES ($1,true,$2,$2)`,
        [legacy.space, legacy.person],
      );
      await admin.query(
        `INSERT INTO threads (id,"spaceId","botId","userId") VALUES ('chat-storica-in-coda',$1,$2,$3)`,
        [legacy.space, legacy.bot, legacy.person],
      );
      await admin.query(
        `INSERT INTO koala_memory_writer_due ("threadId","spaceId","readSeq","queuedSeq","dueAt","firstAt",status)
        VALUES ('chat-storica-in-coda',$1,2,7,now(),now(),'waiting')`,
        [legacy.space],
      );
      await seedHistoricalGuests(admin, legacy);
      await deploy();
      await deploy();
      await verifyHistoricalGuests(admin, runtime.prisma, legacy);
      await verifyHistoricalAppointments(admin, runtime.prisma, legacy);
      const notices = await createKoalaChatsService(runtime.prisma).guestNotices(owner);
      expect(notices.map(({ threadId, userId }) => [threadId, userId]).sort()).toEqual(
        [company.people.guest, company.people.otherGuest]
          .map((id) => [company.threadId, id])
          .sort(),
      );
      const practiceAudit = await admin.query(
        `SELECT "threadId",metadata->>'guestId' AS guest,metadata->>'basis' AS basis FROM audit_events
          WHERE "spaceId"=$1 AND action='chat.guest_access_suspended' ORDER BY guest`,
        [company.spaceId],
      );
      expect(practiceAudit.rows).toEqual(
        [company.people.guest, company.people.otherGuest].sort().map((guest) => ({
          threadId: company.threadId,
          guest,
          basis: "reconstructed",
        })),
      );
      await expect(
        createKoalaChatsService(runtime.prisma).reinviteGuest(owner, {
          threadId: "invito-dubbio",
          userId: "ospite-inventato",
        }),
      ).rejects.toThrow();
      expect(
        (
          await admin.query(
            `SELECT m."modelId" FROM koala_level_grants g JOIN koala_company_models m
           ON g.resource=koala_model_resource(m."connectionId",m."modelId")
         WHERE g.kind='model' AND g."spaceId"=$1 AND g.who=$2`,
            [legacy.space, legacy.person],
          )
        ).rows,
      ).toEqual([{ modelId: "A" }]);
      expect(
        (
          await admin.query(`SELECT s.enabled,s."companyConnectionId",s."companyModelId",d."readSeq",d."queuedSeq"
        FROM koala_memory_writer_settings s JOIN koala_memory_writer_due d USING ("spaceId")
        WHERE d."threadId"='chat-storica-in-coda'`)
        ).rows,
      ).toEqual([
        {
          enabled: true,
          companyConnectionId: null,
          companyModelId: null,
          readSeq: 2,
          queuedSeq: 7,
        },
      ]);
      expect(originalDigest()).toBe(before);
      const guard = await admin.query(
        "SELECT tgenabled FROM pg_trigger WHERE tgrelid='bots'::regclass AND tgname='koala_access_guard_bot_update'",
      );
      expect(guard.rows).toEqual([{ tgenabled: "O" }]);
      const oldDisk = (
        await admin.query('SELECT "homeKey","koalaQuarantined" FROM computers WHERE id=$1', [
          diskId,
        ])
      ).rows[0];
      expect(oldDisk).toEqual({ homeKey: diskId, koalaQuarantined: true });
      const replacement = (
        await admin.query(
          'SELECT c."homeKey" FROM bots b JOIN computers c ON c.id=b."computerId" WHERE b.id=$1',
          [legacy.bot],
        )
      ).rows[0];
      expect(replacement.homeKey).not.toBe(diskId);
      for (const userId of [legacy.person, ...Object.values(company.people)]) {
        expect(
          await runAsTenant({ spaceId: legacy.space, userId }, () =>
            runtime.prisma.computer.findUnique({ where: { id: diskId }, select: { id: true } }),
          ),
        ).toBeNull();
      }
      expect(
        await runAsSystem("test the isolation of the old disk from signed workers", () =>
          runtime.prisma.computer.findUnique({ where: { id: diskId }, select: { id: true } }),
        ),
      ).toBeNull();
      const documented = new Set(
        (
          await admin.query('SELECT hash FROM artifacts WHERE "spaceId"=$1', [legacy.space])
        ).rows.map((row) => row.hash),
      );
      const unowned = readdirSync(archive).filter(
        (path) =>
          !documented.has(
            createHash("sha256")
              .update(readFileSync(join(archive, path)))
              .digest("hex"),
          ),
      );
      expect(unowned).toHaveLength(2);
      await runAsSystem(
        "test fixture: the owner assigns the migrated skill to this office member",
        async () => {
          await runtime.prisma
            .$executeRaw`INSERT INTO koala_level_resources VALUES(${company.spaceId},'skill',${skill.id}) ON CONFLICT DO NOTHING`;
          await runtime.prisma
            .$executeRaw`INSERT INTO koala_level_grants VALUES(${company.spaceId},'skill',${skill.id},'person',${company.people.memberA}) ON CONFLICT DO NOTHING`;
        },
      );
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
