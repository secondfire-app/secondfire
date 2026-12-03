import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { deployMigrations } from "./database/deferred-migrations.js";
import { runAsTenant } from "./database/row-security.js";
import { koalaAssertAccessCoverage } from "./koala-access-coverage.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";
import { koalaAssertChatCoverage } from "./koala-chats-coverage.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";
import { listKoalaPracticeChats, sendKoalaPracticeMessage } from "./koala-practice-chat.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
// The fork at bbd74b387 (memoria fase 5, memory keeper, the three levels, an agent without a
// computer): 426 migrations, the same as a9293b6f5.
const installed = "29990124000000_koala_data_levels";
const practiceChat = [
  "29990124500000_koala_practice_chat",
  "29990124510000_koala_practice_chat_agent",
  "29990124530000_koala_practice_chat_invites",
  "29990124540000_koala_practice_chat_levels",
  // Koala fork, Johnny (20/11/2026): newer migrations the same upgrade applies; none changes a row.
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
  // History is immutable: names and SQL bytes are pinned to bbd74b387.
  expect(names.length).toBe(426);
  expect(hash.digest("hex")).toBe(
    "9ce3db12eb2f0abbde27ef67d2444a13d57c8780e08940567fbc93a8f80b718c",
  );
}

async function catalog(admin: Client) {
  return {
    policies: koalaCanonicalPolicies(
      (
        await admin.query(`SELECT tablename,policyname,cmd,permissive,roles,qual,with_check
      FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname`)
      ).rows,
    ),
    tables: (
      await admin.query(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class
      WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') AND relname <> '_deferred_migrations' ORDER BY relname`)
    ).rows,
    triggers: (
      await admin.query(`SELECT c.relname, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal ORDER BY 1,2`)
    ).rows,
  };
}

// What the upgrade must leave exactly as it was: the practices, their people and sources, the
// consultants of the company and what was shared with them.
async function snapshot(admin: Client) {
  const rows = async (sql: string) => (await admin.query(sql)).rows;
  return {
    clients: await rows(`SELECT * FROM koala_clients ORDER BY id`),
    practices: await rows(
      `SELECT id,"spaceId","clientId",title,status,"createdByUserId","createdAt","archivedAt","archivedByUserId" FROM koala_practices ORDER BY id`,
    ),
    members: await rows(`SELECT * FROM koala_practice_members ORDER BY id`),
    sources: await rows(`SELECT * FROM koala_sources ORDER BY id`),
    versions: await rows(`SELECT * FROM koala_source_versions ORDER BY id`),
    assignments: await rows(`SELECT * FROM koala_consultant_assignments ORDER BY id`),
    invites: await rows(`SELECT * FROM koala_consultant_invites ORDER BY id`),
    artifacts: await rows(
      `SELECT id,"spaceId","userId",name,"storageKey" FROM artifacts ORDER BY id`,
    ),
    credentials: await rows(
      `SELECT id,"userId",provider,label FROM user_model_credentials ORDER BY id`,
    ),
    levels: await rows(`SELECT * FROM koala_artifact_levels ORDER BY "artifactId"`),
    levelEvents: await rows(`SELECT * FROM koala_artifact_level_events ORDER BY id`),
    rules: await rows(`SELECT * FROM koala_level_rules ORDER BY "spaceId", level`),
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "upgrades the bbd74b387 fork to the practice chat without touching a row",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "koala-practice-chat-upgrade-"));
    const old = join(dir, "bbd74b387");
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
        (await admin.query("SELECT to_regclass('public.koala_practice_messages') AS t")).rows[0].t,
      ).toBeNull();
      // Invented data of an installation: a company, a practice with a person and a consultant
      // already invited to it, a consultant invitation still open.
      await admin.query(`INSERT INTO "user" (id,name,email,"updatedAt") VALUES
        ('upc-owner','Titolare inventato','upc-owner@example.test',now()),
        ('upc-member','Persona inventata','upc-member@example.test',now()),
        ('upc-consultant','Commercialista inventato','upc-consultant@example.test',now())`);
      await admin.query(
        `INSERT INTO organization (id,name,slug,"createdAt") VALUES ('upc-org','Azienda inventata','upc-org',now())`,
      );
      await admin.query(
        `INSERT INTO spaces (id,"organizationId",name) VALUES ('upc-space','upc-org','Azienda inventata')`,
      );
      await admin.query(`INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES
        ('upc-m1','upc-org','upc-owner','owner',now()),('upc-m2','upc-org','upc-member','member',now())`);
      await admin.query(`INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES
        ('upc-s1','upc-space','upc-org','upc-owner','owner',now()),('upc-s2','upc-space','upc-org','upc-member','member',now())`);
      await admin.query(
        `INSERT INTO koala_consultant_accounts ("userId", firm, profession) VALUES ('upc-consultant','Studio inventato','Commercialista')`,
      );
      await admin.query(`INSERT INTO koala_consultant_assignments (id,"spaceId","consultantId","invitedByUserId")
        VALUES ('upc-assignment','upc-space','upc-consultant','upc-owner')`);
      await admin.query(`INSERT INTO koala_consultant_invites (id,"tokenHash",email,"spaceId","createdByUserId","expiresAt")
        VALUES ('upc-invite','${"a".repeat(64)}','altro@example.test','upc-space','upc-owner',now() + interval '7 days')`);
      await admin.query(`INSERT INTO koala_clients (id,"spaceId",name,"createdByUserId")
        VALUES ('upc-client','upc-space','Cliente inventato','upc-owner')`);
      await admin.query(`INSERT INTO koala_practices (id,"spaceId","clientId",title,"createdByUserId")
        VALUES ('upc-practice','upc-space','upc-client','Pratica inventata','upc-member')`);
      await admin.query(`INSERT INTO koala_practice_members (id,"spaceId","practiceId","userId",role,"addedByUserId")
        VALUES ('upc-pm','upc-space','upc-practice','upc-consultant','consultant','upc-member')`);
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
      expect(applied).toEqual(
        [...practiceChat, "29990125050000_koala_refresh_upstream_barriers"].sort(),
      );
      expect(await snapshot(admin)).toEqual(before);
      for (const table of [
        "koala_practice_messages",
        "koala_practice_requests",
        "koala_practice_chats",
        "koala_practice_invites",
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
      // The chat of the existing practice opens at once for its people and its consultant.
      const as = (userId: string) => ({ spaceId: "upc-space", userId });
      for (const userId of ["upc-owner", "upc-member", "upc-consultant"])
        expect(
          (
            await runAsTenant(as(userId), () => listKoalaPracticeChats(runtime.prisma, as(userId)))
          ).map((chat) => chat.practiceId),
        ).toEqual(["upc-practice"]);
      const message = await runAsTenant(as("upc-consultant"), () =>
        sendKoalaPracticeMessage(runtime.prisma, as("upc-consultant"), {
          practiceId: "upc-practice",
          text: "Primo messaggio dopo l'aggiornamento.",
        }),
      );
      expect(message.side).toBe("consultant");
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  300_000,
);
