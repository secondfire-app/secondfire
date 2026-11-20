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
import { NOVEMBER_20_UPSTREAM_MIGRATIONS } from "./koala-upstream-history.test-support.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
// The fork at d27aa772a, installed in the owner's copy after memoria fase 1.
const installed = "29990119130000_koala_work_text";
const phaseTwo = [
  "29990120000000_koala_practices",
  "29990120010000_koala_sources",
  "29990120020000_koala_memory_facts",
  "29990120030000_koala_memory_episodes",
];
// The 19/11 upstream merge: meeting migrations dated before the fork's, plus their barrier renewal.
const meetings = [
  "20261230120000_meeting_sessions",
  "20261230130000_meeting_calendar",
  "20261230130100_queue_departed_calendar_disconnect",
  "20261230130200_meeting_occurrence_series",
  "20261230130300_share_meeting_transcripts",
];
const meetingBarriers = "29990120120000_koala_refresh_meeting_barriers";

function copyInstalledHistory(destination: string) {
  mkdirSync(destination);
  cpSync(join(migrations, "migration_lock.toml"), join(destination, "migration_lock.toml"));
  const hash = createHash("sha256");
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !NOVEMBER_20_UPSTREAM_MIGRATIONS.has(entry.name) &&
        entry.name <= installed &&
        !meetings.includes(entry.name),
    )
    .map((entry) => entry.name)
    .sort();
  for (const name of names) {
    cpSync(join(migrations, name), join(destination, name), { recursive: true });
    hash
      .update(name)
      .update("\0")
      .update(readFileSync(join(destination, name, "migration.sql")))
      .update("\0");
  }
  // History is immutable: names and SQL bytes are pinned to d27aa772a.
  expect(names.length).toBe(404);
  expect(hash.digest("hex")).toBe(
    "59cd3fdb991aab6c03ffccdfdcbe5d515847c38b00606a27bb06bc9e07d413e4",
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
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "upgrades the installed d27aa772a fork to memoria fase 2 without touching a row",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "koala-memory-upgrade-"));
    const old = join(dir, "d27aa772a");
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
      for (const table of ["koala_practices", "koala_sources", "koala_memory_facts"])
        expect(
          (await admin.query("SELECT to_regclass($1) AS t", [`public.${table}`])).rows[0].t,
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
      // Every later migration applies once: fase 2 first, then the meeting barriers and the
      // later phases of the fork.
      const later = readdirSync(migrations, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name > installed)
        .map((entry) => entry.name)
        .sort();
      expect(applied).toEqual(later);
      expect(applied.slice(0, phaseTwo.length)).toEqual(phaseTwo);
      expect(applied).toContain(meetingBarriers);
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
      // Existing memory stays space-level and readable as before; the file is not hidden.
      const app = new Client({ connectionString: upgraded.runtimeUrl });
      await app.connect();
      cleanup.unshift(() => app.end());
      await app.query(
        "SELECT set_config('app.space_id','up-space',false), set_config('app.user_id','up-member',false)",
      );
      expect((await app.query("SELECT id FROM memory_documents")).rows).toEqual([
        { id: "up-memory" },
      ]);
      expect((await app.query("SELECT id FROM artifacts")).rows).toEqual([{ id: "up-file" }]);
      for (const table of [
        "koala_clients",
        "koala_practices",
        "koala_sources",
        "koala_memory_facts",
        "koala_memory_episodes",
      ])
        expect((await admin.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n).toBe(0);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  300_000,
);
