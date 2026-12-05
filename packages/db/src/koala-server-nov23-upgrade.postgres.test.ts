import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { requireRuntimeDatabaseAccess } from "./database/database-access.js";
import { deployMigrations } from "./database/deferred-migrations.js";
import { runAsTenant } from "./database/row-security.js";
import { koalaAssertAccessCoverage } from "./koala-access-coverage.js";
import {
  createIsolatedKoalaDatabase,
  DEFERRED_GIRO_13_MIGRATIONS,
  OFFICIAL_GIRO_13_MIGRATIONS,
} from "./koala-access-isolated-database.test-support.js";
import { koalaAssertChatCoverage } from "./koala-chats-coverage.js";
import { upgradedComputerSnapshot } from "./koala-computer-upgrade.test-support.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
// Exact migration history of the current remote Koala base, 343f801d9 (23/11/2026).
// Only the seven incoming official migrations, the one of «Officina» and the memory index
// added the same day are absent; existing SQL must stay byte-identical.
const added = [
  ...OFFICIAL_GIRO_13_MIGRATIONS,
  "20261231155000_speech_cost_organization",
  "20261231160000_drop_speech_allowances",
  "20261231160000_task_prompt_inert_plaintext",
  "20261231170000_admin_deployment_model",
  "20261231180000_routine_failure_paused_at",
  "20261231190000_account_chat_preferences",
  "20261231210000_routine_owner_computer",
  // Koala fork, 24/11/2026: test this additive table after the pinned server history.
  "20261231220000_media_charges",
  // Koala fork, 25/11/2026: apply routine end dates after the pinned server history.
  "20261231230000_routine_ends_at",
  // Koala fork, 26/11/2026: apply pages, sounds and credit codes after the pinned history.
  "20270101000100_page_images",
  "20270101000200_notification_sounds",
  "20270101000200_page_reader_states",
  "20270101000300_access_grant_codes",
  // Koala fork, 27/11/2026: organization sharing and agent API access are not in this history.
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
  // Koala fork, «Officina» (23/11/2026): not in the base either. A new table and a function;
  // rows are only added (who had already written in a followed chat counts as told).
  "29990132000000_koala_officina",
  // Koala fork, memoria: ricerca unica (23/11/2026): two new tables (the pieces of memory with
  // their fingerprints, and where the index has arrived) and their policies; no row changes.
  "29990133000000_koala_memory_pieces",
  // Koala fork, memoria pulita (23/11/2026): two new tables, one nullable column and two wider
  // checks on the keeper's register. No existing row changes.
  "29990134000000_koala_memory_cleaning",
  // Koala fork, memoria: «Risposta scritta in Chiedi alla memoria» (23/11/2026): one new table
  // (the space switch, off by default) and its policies; no row changes.
  "29990135000000_koala_memory_answer_setting",
  // Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026): five new tables (the space
  // switch, off by default, the queue of the chats to read, the register of the passes, the
  // agents' notes for the writer, the counts asked before the passage) and their policies; no
  // row changes.
  "29990136000000_koala_memory_writer",
  "29990137000000_koala_memory_writer_model",
  "29990138000000_koala_refresh_organization_barriers",
  // Koala fork, 02/12/2026: versions and approvals of procedures shared with the organization.
  "29990139000000_koala_organization_procedures",
  "29990140000000_koala_shared_procedure_files",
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
].sort();
const deferred = ["20261231160000_drop_speech_allowances", ...DEFERRED_GIRO_13_MIGRATIONS];

function copyServerHistory(destination: string) {
  cpSync(join(migrations, "migration_lock.toml"), join(destination, "migration_lock.toml"));
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !added.includes(entry.name))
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
  // History is immutable: names and SQL bytes are pinned to what the base applied (commit
  // 343f801d9, before the seven migrations included on 23/11).
  expect(names).toHaveLength(463);
  expect(names.at(-1)).toBe("29990131000000_koala_johnny_status");
  expect(hash.digest("hex")).toBe(
    "a2c988da87b799bea3395c86c16517faef64cb2caf7cda7a4847c5fdae1784c9",
  );
}

async function catalog(admin: Client) {
  const rows = async (sql: string) => (await admin.query(sql)).rows;
  return {
    policies: koalaCanonicalPolicies(
      await rows(`SELECT tablename,policyname,cmd,permissive,roles,qual,with_check
        FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname`),
    ),
    tables: await rows(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class
      WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') AND relname <> '_deferred_migrations' ORDER BY relname`),
    columns: await rows(`SELECT table_name,column_name,data_type,is_nullable,column_default
      FROM information_schema.columns WHERE table_schema='public' AND table_name <> '_deferred_migrations'
      ORDER BY table_name,column_name`),
    triggers:
      await rows(`SELECT c.relname, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal ORDER BY 1,2`),
    functions: await rows(`SELECT p.proname, md5(pg_get_functiondef(p.oid)) AS body FROM pg_proc p
      WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'koala%' AND p.prokind = 'f'
      ORDER BY 1,2`),
  };
}

// The rows an installation already has: the company, its people, an agent, who sees it, its chat,
// its team, a computer and a routine. The upgrade adds columns with defaults and must not change them.
async function snapshot(admin: Client) {
  const rows = async (sql: string) => (await admin.query(sql)).rows;
  return {
    grantsSpeech: await rows('SELECT * FROM speech_allowances ORDER BY "userId"'),
    speechCosts: await rows(
      'SELECT id,"userId","spaceId","accountedMicros","reservedMicros" FROM speech_costs ORDER BY id',
    ),
    threads: await rows(
      'SELECT id,"spaceId","botId","userId","isPrimary" FROM threads ORDER BY id',
    ),
    messages: await rows('SELECT id,"threadId",seq,role,blocks FROM messages ORDER BY id'),
    users: await rows(`SELECT id,name,email FROM "user" ORDER BY id`),
    members: await rows(`SELECT id,"spaceId","userId",role FROM space_members ORDER BY id`),
    bots: await rows(`SELECT id,"spaceId","userId",name,"archivedAt" FROM bots ORDER BY id`),
    grants: await rows(`SELECT * FROM koala_access_grants ORDER BY id`),
    teams: await rows(`SELECT * FROM koala_agent_teams ORDER BY id`),
    teamMembers: await rows(`SELECT * FROM koala_agent_team_members ORDER BY "teamId","botId"`),
    computers: await rows(
      `SELECT id,"spaceId","userId","scopeKey","homeKey",kind FROM computers ORDER BY id`,
    ),
    routines: await rows(
      `SELECT id,"spaceId","botId","userId",name,prompt FROM routines ORDER BY id`,
    ),
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "previews and upgrades the November 23 Koala base without losing grants, access or chats",
  async () => {
    const old = mkdtempSync(join(tmpdir(), "koala-server-nov23-"));
    const cleanup: (() => Promise<void>)[] = [];
    try {
      copyServerHistory(old);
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
        (await admin.query("SELECT to_regclass('public.speech_allowances') AS t")).rows[0].t,
      ).toBe("speech_allowances");

      // Invented data only.
      await admin.query(`INSERT INTO "user" (id,name,email,"updatedAt") VALUES
        ('srv-owner','Titolare inventato','srv-owner@example.test',now()),
        ('srv-member','Persona inventata','srv-member@example.test',now())`);
      await admin.query(
        `INSERT INTO organization (id,name,slug,"createdAt") VALUES ('srv-org','Azienda inventata','srv-org',now())`,
      );
      await admin.query(
        `INSERT INTO spaces (id,"organizationId",name) VALUES ('srv-space','srv-org','Azienda inventata')`,
      );
      await admin.query(`INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES
        ('srv-m1','srv-org','srv-owner','owner',now()),('srv-m2','srv-org','srv-member','member',now())`);
      await admin.query(`INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES
        ('srv-s1','srv-space','srv-org','srv-owner','owner',now()),('srv-s2','srv-space','srv-org','srv-member','member',now())`);
      await admin.query(`INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES
        ('srv-lead','srv-space','srv-owner','Capo inventato','#3366ff',now()),
        ('srv-helper','srv-space','srv-owner','Aiutante inventato','#33aa66',now())`);
      await admin.query(`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level) VALUES
        ('srv-grant','srv-space','srv-lead','everyone','full')`);
      await admin.query(`INSERT INTO koala_agent_teams (id,"spaceId",name,"leaderBotId","createdByUserId","createdByName")
        VALUES ('srv-team','srv-space','Team inventato','srv-lead','srv-owner','Titolare inventato')`);
      await admin.query(`INSERT INTO koala_agent_team_members ("spaceId","teamId","botId") VALUES
        ('srv-space','srv-team','srv-lead'),('srv-space','srv-team','srv-helper')`);
      await admin.query(`INSERT INTO computers (id,"spaceId","userId","scopeKey","homeKey",kind,"updatedAt")
        VALUES ('srv-computer','srv-space','srv-owner','srv-scope','srv-home','cloud',now())`);
      await admin.query(`INSERT INTO routines (id,"spaceId","botId","userId",name,prompt,crons,"updatedAt")
        VALUES ('srv-routine','srv-space','srv-lead','srv-owner','Routine inventata','Controlla la posta',ARRAY['0 9 * * 1'],now())`);
      await admin.query(`INSERT INTO speech_allowances ("userId","limitMicros","usedMicros","expiresAt")
        VALUES ('srv-owner',3000000,17,'2099-01-01')`);
      await admin.query(`INSERT INTO speech_costs (id,"userId","spaceId",provider,operation,model,unit,"accountedMicros","reservedMicros","microsPerUnit","pricingSource","pricingVersion")
        VALUES ('srv-speech','srv-owner','srv-space','invented','synthesis','invented','characters',17,17,1,'invented','invented')`);
      await admin.query(`INSERT INTO threads (id,"spaceId","botId","primaryBotId","userId")
        VALUES ('srv-chat','srv-space','srv-lead','srv-lead','srv-owner')`);
      await admin.query(`INSERT INTO messages (id,"threadId",seq,role,blocks)
        VALUES ('srv-message','srv-chat',0,'user','[{"kind":"text","text":"Messaggio inventato"}]')`);
      await admin.query(`INSERT INTO space_keys (id,"spaceId",version,"masterKeyId","wrappedKey")
        VALUES ('srv-key','srv-space',1,'invented-master','invented-wrapped-key')`);
      await admin.query(`INSERT INTO tasks (id,"spaceId","botId","threadId","userId",prompt,status,"updatedAt") VALUES
        ('srv-plain','srv-space','srv-lead','srv-chat','srv-owner','rkz1:missing-key:testo inventato','completed',now()),
        ('srv-encrypted','srv-space','srv-lead','srv-chat','srv-owner','rkz1:srv-key:ciphertext-inventato','completed',now()),
        ('srv-normal','srv-space','srv-lead','srv-chat','srv-owner','Promemoria inventato','completed',now())`);
      // Read-only preview on this isolated copy, before any incoming migration runs.
      await admin.query("BEGIN READ ONLY");
      const preview = {
        speechCostsToAttribute: (
          await admin.query(
            'SELECT count(*)::int AS n FROM speech_costs c JOIN spaces s ON s.id=c."spaceId"',
          )
        ).rows[0].n,
        speechGrants: (await admin.query("SELECT count(*)::int AS n FROM speech_allowances"))
          .rows[0].n,
        inertPrompts: (
          await admin.query(`SELECT count(*)::int AS n FROM tasks
          WHERE prompt LIKE 'rkz1:%:%' AND NOT EXISTS (
            SELECT 1 FROM space_keys WHERE id = split_part(tasks.prompt, ':', 2))`)
        ).rows[0].n,
      };
      await admin.query("COMMIT");
      expect(preview).toEqual({ speechGrants: 1, inertPrompts: 1, speechCostsToAttribute: 1 });
      process.stdout.write(`Koala migration preview (invented copy): ${JSON.stringify(preview)}\n`);
      const before = await snapshot(admin);

      const deploy = () =>
        deployMigrations({
          migrationUrl: upgraded.migrationUrl,
          migrationsDir: migrations,
          dbPackageDir,
        });
      const appliedAfter = async () =>
        (
          await admin.query(
            `SELECT migration_name FROM _prisma_migrations
            WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL AND migration_name = ANY($1) ORDER BY 1`,
            [added],
          )
        ).rows.map((row) => row.migration_name);
      // The approved speech migration and the giro 13 follow-ups wait for the next deploy.
      await deploy();
      expect(await appliedAfter()).toEqual(added.filter((name) => !deferred.includes(name)));
      expect(await snapshot(admin)).toEqual(await upgradedComputerSnapshot(admin, before));
      expect(
        (await admin.query('SELECT id,"organizationId" FROM speech_costs ORDER BY id')).rows,
      ).toEqual([{ id: "srv-speech", organizationId: "srv-org" }]);
      const expectedPrompts = [
        { id: "srv-encrypted", prompt: "rkz1:srv-key:ciphertext-inventato" },
        { id: "srv-normal", prompt: "Promemoria inventato" },
        { id: "srv-plain", prompt: "\u200Brkz1:missing-key:testo inventato" },
      ];
      expect((await admin.query("SELECT id,prompt FROM tasks ORDER BY id")).rows).toEqual(
        expectedPrompts,
      );
      // The next run applies them; a third has nothing left.
      await deploy();
      expect(await appliedAfter()).toEqual(added);
      await deploy();
      expect(await appliedAfter()).toEqual(added);
      expect(
        (
          await admin.query(
            "SELECT count(*)::int AS n FROM _prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL",
          )
        ).rows[0].n,
      ).toBe(0);

      // Old records survive, including the quarantined home, with one empty replacement.
      expect(await snapshot(admin)).toEqual(await upgradedComputerSnapshot(admin, before));
      expect((await admin.query("SELECT id,prompt FROM tasks ORDER BY id")).rows).toEqual(
        expectedPrompts,
      );
      expect(
        (await admin.query(`SELECT size,"runningSize" FROM computers WHERE id='srv-computer'`))
          .rows[0],
      ).toEqual({ size: "standard", runningSize: null });
      expect(
        (await admin.query(`SELECT "resumeOnRestore" FROM routines WHERE id='srv-routine'`)).rows[0]
          .resumeOnRestore,
      ).toBe(false);
      // Same catalog as a fresh installation: policies, tables, columns, triggers, Koala functions.
      expect(await catalog(admin)).toEqual(await catalog(freshAdmin));
      const runtime = createDb(upgraded.runtimeUrl, { encryptContent: false });
      cleanup.unshift(() => runtime.pool.end());
      await requireRuntimeDatabaseAccess(runtime.prisma);
      await koalaAssertAccessCoverage(runtime.prisma);
      await runAsTenant({ userId: "srv-owner", spaceId: "srv-space" }, async () => {
        expect(await runtime.prisma.message.count({ where: { threadId: "srv-chat" } })).toBe(1);
      });
      const unsafe = createDb(upgraded.migrationUrl, { encryptContent: false });
      cleanup.unshift(() => unsafe.pool.end());
      await expect(requireRuntimeDatabaseAccess(unsafe.prisma)).rejects.toThrow();
      await koalaAssertChatCoverage(runtime.prisma);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(old, { recursive: true, force: true });
    }
  },
  300_000,
);
