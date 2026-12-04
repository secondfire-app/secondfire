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
import {
  createIsolatedKoalaDatabase,
  OFFICIAL_GIRO_13_MIGRATIONS,
} from "./koala-access-isolated-database.test-support.js";
import { koalaAssertChatCoverage } from "./koala-chats-coverage.js";
import { upgradedComputerSnapshot } from "./koala-computer-upgrade.test-support.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
// Koala fork, unione Rakazo del 21/11/2026 sul server di prova: the test server has 444
// migrations, ending with the news board (integrazione del 21/11: Johnny revisore, projects, the
// company's koala, name and role, chats in the sidebar, news). The merge brings the 15 upstream
// migrations of 21/11/2026, which sort before 2999, and the Koala barrier refresh that sorts
// before 29990126: on the server they all run after the Koala migrations of the day.
// The 22/11 merge adds three more upstream migrations. Keep the pinned server history
// unchanged and exercise these migrations in the upgrade, including the deferred speech migration kept inert by Koala.
const added = [
  ...OFFICIAL_GIRO_13_MIGRATIONS,
  "20261230130400_computer_size_allowance",
  "20261230130400_native_calendar",
  "20261230130400_page_collaboration",
  "20261230130400_routine_resume_on_restore",
  "20261230130500_meeting_allowance_uses",
  "20261230130500_page_revision_consent",
  "20261230130600_page_section_occurrence",
  "20261231120000_computer_home_versions",
  "20261231120000_pruned_message_nonces",
  "20261231130000_push_registrations_unmirror",
  "20261231130100_drop_push_registrations_unmirror",
  "20261231140000_computer_allowance_grants",
  "20261231140000_computer_size_per_computer",
  "20261231140100_drop_organization_computer_size",
  "20261231150000_usage_record_billing",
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
  "29990125050000_koala_refresh_upstream_barriers",
  // Koala fork, 22/11/2026, after the server's history of 21/11: file dei risultati in chat and
  // «Johnny segue questa chat».
  "29990130000000_koala_result_files",
  "29990130010000_koala_johnny_follow",
  // Koala fork, lo stato di Johnny si vede (22/11/2026): five nullable columns and a trigger; no
  // row changes.
  "29990131000000_koala_johnny_status",
  // Koala fork, «Officina» (23/11/2026): a new table and a function; rows are only added (who
  // had already written in a followed chat counts as told).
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
];
// Two upstream migrations are `-- deferred`: the first run after the install holds them back.
// The 22/11 merge adds a third deferred migration, preserving the operator speech allowances.
const deferred = [
  "20261231130100_drop_push_registrations_unmirror",
  "20261231140100_drop_organization_computer_size",
  "20261231160000_drop_speech_allowances",
];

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
  // History is immutable: names and SQL bytes are pinned to what the server applied (read on
  // the server on 21/11/2026: 444 migrations, the last one the news board).
  expect(names).toHaveLength(444);
  expect(names.at(-1)).toBe("29990129300000_koala_news");
  expect(hash.digest("hex")).toBe(
    "41fc207edb5cf74fb3afb787ed1d7af5baa14aa5a974459ec7aaa768fd70d2cd",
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
  "upgrades the test server of 21/11 to the November 21 upstream like a fresh installation",
  async () => {
    const old = mkdtempSync(join(tmpdir(), "koala-server-nov21-"));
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
        (await admin.query("SELECT to_regclass('public.native_calendar_requests') AS t")).rows[0].t,
      ).toBeNull();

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
      // The install's run: everything but the two deferred migrations, which wait one release.
      // The additional speech drop from 22/11 waits with them.
      await deploy();
      expect(await appliedAfter()).toEqual(added.filter((name) => !deferred.includes(name)));
      expect(
        (await admin.query(`SELECT "computerSize" FROM organization WHERE id='srv-org'`)).rows[0]
          .computerSize,
      ).toBe("standard");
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
      expect(
        (await admin.query(`SELECT size,"runningSize" FROM computers WHERE id='srv-computer'`))
          .rows[0],
      ).toEqual({ size: "standard", runningSize: null });
      expect(
        (await admin.query(`SELECT "resumeOnRestore" FROM routines WHERE id='srv-routine'`)).rows[0]
          .resumeOnRestore,
      ).toBe(false);
      for (const table of [
        "native_calendar_requests",
        "page_grants",
        "page_comments",
        "page_revision_requests",
        "meeting_allowance_uses",
        "computer_home_versions",
        "pruned_message_nonces",
        "computer_allowance_grants",
      ]) {
        expect(
          (await admin.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n,
          table,
        ).toBe(0);
      }

      // Same catalog as a fresh installation: policies, tables, columns, triggers, Koala functions.
      expect(await catalog(admin)).toEqual(await catalog(freshAdmin));
      const runtime = createDb(upgraded.runtimeUrl, { encryptContent: false });
      cleanup.unshift(() => runtime.pool.end());
      await koalaAssertAccessCoverage(runtime.prisma);
      await koalaAssertChatCoverage(runtime.prisma);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(old, { recursive: true, force: true });
    }
  },
  300_000,
);
