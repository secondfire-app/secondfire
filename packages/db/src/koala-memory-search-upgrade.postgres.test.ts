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
import { searchKoalaPracticeMemory } from "./koala-memory-search.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
// The fork at 38afef01f, installed in the owner's copy after memoria fase 2.
const installed = "29990120030000_koala_memory_episodes";
// The 19/11 upstream merge: meeting migrations dated before the fork's, which the owner's
// copy at 38afef01f does not have, plus their barrier renewal.
const meetings = [
  "20261230120000_meeting_sessions",
  "20261230130000_meeting_calendar",
  "20261230130100_queue_departed_calendar_disconnect",
  "20261230130200_meeting_occurrence_series",
  "20261230130300_share_meeting_transcripts",
];
const meetingBarriers = "29990120120000_koala_refresh_meeting_barriers";
const phaseThree = ["29990121000000_koala_memory_search"];

function copyInstalledHistory(destination: string) {
  mkdirSync(destination);
  cpSync(join(migrations, "migration_lock.toml"), join(destination, "migration_lock.toml"));
  const hash = createHash("sha256");
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && entry.name <= installed && !meetings.includes(entry.name),
    )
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
  // History is immutable: names and SQL bytes are pinned to 38afef01f.
  expect(names.length).toBe(408);
  expect(hash.digest("hex")).toBe(
    "bd9bde258c15838e0ab5cf3ff68682f17e5c02cd2854ab950e82d1102f719903",
  );
}

async function catalog(admin: Client) {
  return {
    // Same predicates, AND operands in a fixed order: see koala-policy-text.test-support.ts.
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

// What the upgrade must leave exactly as it was.
async function snapshot(admin: Client) {
  return {
    memories: (
      await admin.query(
        `SELECT id,"spaceId","userId","botId",scope,path,content,revision FROM memory_documents ORDER BY id`,
      )
    ).rows,
    artifacts: (
      await admin.query(`SELECT id,"spaceId",name,"storageKey",hash FROM artifacts ORDER BY id`)
    ).rows,
    members: (await admin.query(`SELECT "spaceId","userId",role FROM space_members ORDER BY 1,2`))
      .rows,
    practices: (
      await admin.query(
        `SELECT id,"spaceId","clientId",title,status,"createdByUserId","createdAt","archivedAt","archivedByUserId" FROM koala_practices ORDER BY id`,
      )
    ).rows,
    passages: (await admin.query(`SELECT * FROM koala_source_passages ORDER BY id`)).rows,
    facts: (await admin.query(`SELECT * FROM koala_memory_facts ORDER BY id`)).rows,
    episodes: (await admin.query(`SELECT * FROM koala_memory_episodes ORDER BY id`)).rows,
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "upgrades the installed 38afef01f fork to memoria fase 3 without touching a row",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "koala-memory-search-upgrade-"));
    const old = join(dir, "38afef01f");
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
        (await admin.query("SELECT to_regclass('public.koala_memory_search_terms') AS t")).rows[0]
          .t,
      ).toBeNull();
      // Invented data of an existing installation: a company, its people, a memory, a file.
      await admin.query(`INSERT INTO "user" (id,name,email,"updatedAt") VALUES
        ('up-owner','Titolare inventato','up-owner@example.test',now()),
        ('up-member','Persona inventata','up-member@example.test',now())`);
      await admin.query(
        `INSERT INTO organization (id,name,slug,"createdAt") VALUES ('up-org','Azienda inventata','up-org',now())`,
      );
      await admin.query(
        `INSERT INTO spaces (id,"organizationId",name) VALUES ('up-space','up-org','Azienda inventata')`,
      );
      await admin.query(`INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES
        ('up-m1','up-org','up-owner','owner',now()),('up-m2','up-org','up-member','member',now())`);
      await admin.query(`INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES
        ('up-s1','up-space','up-org','up-owner','owner',now()),('up-s2','up-space','up-org','up-member','member',now())`);
      await admin.query(`INSERT INTO memory_documents (id,"spaceId","userId",scope,path,content,"updatedAt")
        VALUES ('up-memory','up-space','up-owner','space','MEMORY.md','Regola inventata dello spazio.',now())`);
      await admin.query(`INSERT INTO artifacts (id,"spaceId","userId",name,"mimeType",size,hash,"storageKey")
        VALUES ('up-file','up-space','up-owner','inventato.txt','text/plain',4,'0000','up-storage')`);
      // Memoria fase 2 in plaintext: a practice, a source version with a passage, a fact, an episode.
      await admin.query(
        `INSERT INTO koala_clients (id,"spaceId",name) VALUES ('up-client','up-space','Cliente inventato')`,
      );
      await admin.query(`INSERT INTO koala_practices (id,"spaceId","clientId",title,"createdByUserId")
        VALUES ('up-practice','up-space','up-client','Pratica inventata','up-member')`);
      await admin.query(`INSERT INTO koala_sources (id,"spaceId","practiceId",title)
        VALUES ('up-source','up-space','up-practice','Contratto inventato')`);
      await admin.query(`INSERT INTO artifacts (id,"spaceId","userId",name,"mimeType",size,hash,"storageKey")
        VALUES ('up-source-file','up-space','up-member','contratto.txt','text/plain',4,'0001','up-source-storage')`);
      await admin.query(`INSERT INTO koala_source_versions (id,"spaceId","practiceId","sourceId",version,"artifactId",
          "fileName","mimeType",size,sha256,channel,origin,extraction)
        VALUES ('up-version','up-space','up-practice','up-source',1,'up-source-file','contratto.txt','text/plain',4,
          repeat('a',64),'upload','person','done')`);
      await admin.query(`INSERT INTO koala_source_passages (id,"spaceId","practiceId","sourceId","versionId",ordinal,locator,text,"textSha256")
        VALUES ('up-passage','up-space','up-practice','up-source','up-version',1,'paragrafo 1',
          'Durata del contratto: ventiquattro mesi.', encode(sha256('Durata del contratto: ventiquattro mesi.'),'hex'))`);
      await admin.query(`INSERT INTO koala_memory_facts (id,"spaceId","practiceId","lineageId",version,subject,statement,value,"valueSha256",origin,status)
        VALUES ('up-fact','up-space','up-practice','up-fact',1,'contratto.preavviso','Preavviso di trenta giorni.','30 giorni',encode(sha256('30 giorni'),'hex'),'agent','proposed')`);
      await admin.query(`INSERT INTO koala_memory_episodes (id,"spaceId","practiceId",kind,title,summary,"occurredAt",origin)
        VALUES ('up-episode','up-space','up-practice','action','Telefonata inventata','Discusso il rinnovo.',now(),'agent')`);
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
      // Every later migration applies once: the meeting barriers, then fase 3 and what follows.
      const later = readdirSync(migrations, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name > installed)
        .map((entry) => entry.name)
        .sort();
      expect(applied).toEqual(later);
      expect(applied).toEqual(expect.arrayContaining([meetingBarriers, ...phaseThree]));
      expect(
        (
          await admin.query(
            `SELECT migration_name FROM _prisma_migrations WHERE migration_name = ANY($1) ORDER BY 1`,
            [meetings],
          )
        ).rows.map((row) => row.migration_name),
      ).toEqual(meetings);
      expect(await snapshot(admin)).toEqual(before);
      expect(await catalog(admin)).toEqual(reference);

      const runtime = createDb(upgraded.runtimeUrl, { encryptContent: false });
      cleanup.unshift(() => runtime.pool.end());
      await koalaAssertAccessCoverage(runtime.prisma);
      await koalaAssertChatCoverage(runtime.prisma);
      // Plaintext memory of fase 2 is found by its words at once, with no maintenance run.
      expect(
        (await admin.query("SELECT count(*)::int AS n FROM koala_memory_search_terms")).rows[0].n,
      ).toBe(0);
      const scope = { spaceId: "up-space", userId: "up-member" };
      const search = (query: string) =>
        runAsTenant(scope, () =>
          searchKoalaPracticeMemory(runtime.prisma, scope, { practiceId: "up-practice", query }),
        );
      expect((await search("durata del contratto")).hits.map((hit) => hit.id)).toEqual([
        "up-passage",
      ]);
      expect((await search("telefonata")).hits.map((hit) => hit.id)).toEqual(["up-episode"]);
      // A pending fact is found, and listed as excluded until a person confirms it.
      expect((await search("preavviso")).excluded.map((row) => [row.id, row.reason])).toEqual([
        ["up-fact", "in attesa di conferma di una persona"],
      ]);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  300_000,
);
