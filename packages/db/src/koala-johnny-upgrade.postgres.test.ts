import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { deployMigrations } from "./database/deferred-migrations.js";
import { koalaAssertAccessCoverage } from "./koala-access-coverage.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";
import { koalaAssertChatCoverage } from "./koala-chats-coverage.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
// Koala fork, unione 20/11/2026: the fork at f44af8444, the version the owner's copy runs, has 430
// migrations. The merge of the test server's branch adds Johnny's five; none writes a row.
const installed = "29990124540000_koala_practice_chat_levels";
const johnny = [
  "29990125000000_koala_johnny",
  "29990125010000_koala_johnny_person",
  "29990125020000_koala_johnny_agents",
  "29990125030000_koala_johnny_references",
  "29990125040000_koala_johnny_teaching",
  // Koala fork, agenti nella chat (21/11/2026): a new table and the chat barrier; no row changes.
  "29990126000000_koala_chat_agents",
  // Koala fork, lettura dei siti web (21/11/2026): a new table and its policies; no row changes.
  "29990126010000_koala_web_reading",
  // Koala fork, team (21/11/2026): new tables, a column and the chat barrier; no row changes.
  "29990127000000_koala_agent_teams",
  // Koala fork, Johnny revisore (21/11/2026): new tables, their policies and triggers; no row changes.
  "29990127010000_koala_johnny_review",
  // Koala fork, progetti (21/11/2026): new columns of the practices with fill values, new tables;
  // no row rewritten.
  "29990128100000_koala_projects",
  // Koala fork, koala dell'azienda (21/11/2026): a new table and its policies; no row changes.
  "29990128200000_koala_space_look",
  // Koala fork, nome e ruolo (21/11/2026): a column with a default; no row changes.
  "29990128300000_koala_agent_role",
  // Koala fork, chat nella barra (21/11/2026): a table, three columns and the chat barrier.
  "29990128310000_koala_chat_places",
  // Koala fork, bacheca «Novità» (21/11/2026): three new tables and their policies; no row changes.
  "29990129300000_koala_news",
  // Koala fork, file dei risultati in chat (22/11/2026): a new table and its policies; no row changes.
  "29990130000000_koala_result_files",
  // Koala fork, «Johnny segue questa chat» (22/11/2026): a new table, the case kind check widened
  // and the case trigger replaced; no row changes.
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
  // Koala fork, 27/11/2026: protect the new organization login grants after the installed scans.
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

function copyInstalledHistory(destination: string) {
  mkdirSync(destination);
  cpSync(join(migrations, "migration_lock.toml"), join(destination, "migration_lock.toml"));
  const hash = createHash("sha256");
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name <= installed)
    .map((entry) => entry.name)
    // Later upstream migrations sort before 2999, but were not in the pinned installation.
    .filter((name) => name.startsWith("2999") || name < "20261230130400")
    .sort();
  for (const name of names) {
    cpSync(join(migrations, name), join(destination, name), { recursive: true });
    hash
      .update(name)
      .update("\0")
      .update(readFileSync(join(destination, name, "migration.sql")))
      .update("\0");
  }
  // History is immutable: names and SQL bytes are pinned to f44af8444.
  expect(names.length).toBe(430);
  expect(hash.digest("hex")).toBe(
    "3c4dc56f7523c6a385362d4c3b4604be672bba205eef3d66ac5dccb59f477d50",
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
    triggers:
      await rows(`SELECT c.relname, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal ORDER BY 1,2`),
    // Johnny replaces koala_pending_approval_open: the upgraded body must be the fresh one.
    functions: await rows(`SELECT p.proname, md5(pg_get_functiondef(p.oid)) AS body FROM pg_proc p
      WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'koala%' AND p.prokind = 'f'
      ORDER BY 1,2`),
  };
}

// What the upgrade must leave exactly as it was: the company, its people, its agent and who sees it.
async function snapshot(admin: Client) {
  const rows = async (sql: string) => (await admin.query(sql)).rows;
  return {
    users: await rows(`SELECT id,name,email FROM "user" ORDER BY id`),
    members: await rows(`SELECT id,"spaceId","userId",role FROM space_members ORDER BY id`),
    bots: await rows(`SELECT id,"spaceId","userId",name,"archivedAt" FROM bots ORDER BY id`),
    grants: await rows(`SELECT * FROM koala_access_grants ORDER BY id`),
    chats: await rows(`SELECT * FROM koala_chats ORDER BY "threadId"`),
    approvals: await rows(`SELECT * FROM koala_pending_approvals ORDER BY id`),
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "upgrades the f44af8444 fork to Johnny without touching a row",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "koala-johnny-upgrade-"));
    const old = join(dir, "f44af8444");
    const cleanup: (() => Promise<void>)[] = [];
    try {
      copyInstalledHistory(old);
      const fresh = await createIsolatedKoalaDatabase();
      cleanup.unshift(fresh.drop);
      const freshAdmin = new Client({ connectionString: fresh.migrationUrl });
      await freshAdmin.connect();
      cleanup.unshift(() => freshAdmin.end());
      const reference = await catalog(freshAdmin);

      const upgraded = await createIsolatedKoalaDatabase(old);
      cleanup.unshift(upgraded.drop);
      const admin = new Client({ connectionString: upgraded.migrationUrl });
      await admin.connect();
      cleanup.unshift(() => admin.end());
      expect(
        (await admin.query("SELECT to_regclass('public.koala_support_requests') AS t")).rows[0].t,
      ).toBeNull();
      // Invented data of an installation: a company, two people, an agent everyone sees.
      await admin.query(`INSERT INTO "user" (id,name,email,"updatedAt") VALUES
        ('unj-owner','Titolare inventato','unj-owner@example.test',now()),
        ('unj-member','Persona inventata','unj-member@example.test',now())`);
      await admin.query(
        `INSERT INTO organization (id,name,slug,"createdAt") VALUES ('unj-org','Azienda inventata','unj-org',now())`,
      );
      await admin.query(
        `INSERT INTO spaces (id,"organizationId",name) VALUES ('unj-space','unj-org','Azienda inventata')`,
      );
      await admin.query(`INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES
        ('unj-m1','unj-org','unj-owner','owner',now()),('unj-m2','unj-org','unj-member','member',now())`);
      await admin.query(`INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES
        ('unj-s1','unj-space','unj-org','unj-owner','owner',now()),('unj-s2','unj-space','unj-org','unj-member','member',now())`);
      await admin.query(`INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt")
        VALUES ('unj-bot','unj-space','unj-owner','Agente inventato','#3366ff',now())`);
      await admin.query(`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
        VALUES ('unj-grant','unj-space','unj-bot','everyone','full')`);
      const before = await snapshot(admin);

      const deploy = () =>
        deployMigrations({
          migrationUrl: upgraded.migrationUrl,
          migrationsDir: migrations,
          dbPackageDir,
        });
      await deploy();
      await deploy(); // A second run has nothing to apply.
      const applied = (
        await admin.query(
          `SELECT migration_name FROM _prisma_migrations WHERE migration_name > $1 ORDER BY 1`,
          [installed],
        )
      ).rows.map((row) => row.migration_name);
      // The upstream barrier refresh sorts between Johnny and the chat agents of 21/11/2026.
      expect(applied).toEqual([...johnny, "29990125050000_koala_refresh_upstream_barriers"].sort());
      expect(
        (
          await admin.query(
            `SELECT count(*)::int AS n FROM _prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL`,
          )
        ).rows[0].n,
      ).toBe(0);
      expect(await snapshot(admin)).toEqual(before);
      for (const table of [
        "koala_support_agents",
        "koala_support_requests",
        "koala_support_people",
      ])
        expect(
          (await admin.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n,
          table,
        ).toBe(0);
      expect(await catalog(admin)).toEqual(reference);

      const runtime = createDb(upgraded.runtimeUrl, { encryptContent: false });
      cleanup.unshift(() => runtime.pool.end());
      await koalaAssertAccessCoverage(runtime.prisma);
      await koalaAssertChatCoverage(runtime.prisma);
      // An agent that is not Johnny keeps working as before: its access changes, and it can go.
      await admin.query(`UPDATE koala_access_grants SET level = 'hidden' WHERE id = 'unj-grant'`);
      expect(
        (await admin.query(`SELECT level FROM koala_access_grants WHERE id = 'unj-grant'`)).rows,
      ).toEqual([{ level: "hidden" }]);
      await admin.query(`DELETE FROM bots WHERE id = 'unj-bot'`);
      expect((await admin.query(`SELECT count(*)::int AS n FROM bots`)).rows[0].n).toBe(0);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  300_000,
);
