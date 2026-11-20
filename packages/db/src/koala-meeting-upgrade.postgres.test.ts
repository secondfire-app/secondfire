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
// What the 19/11 upstream merge adds on top of the fork at 38afef01f (memoria fasi 1 e 2).
const merged = [
  "20261230120000_meeting_sessions",
  "20261230130000_meeting_calendar",
  "20261230130100_queue_departed_calendar_disconnect",
  "20261230130200_meeting_occurrence_series",
  "20261230130300_share_meeting_transcripts",
  "29990120120000_koala_refresh_meeting_barriers",
];
// The last migration of the fork at 38afef01f; later phases of the fork follow it.
const installedHead = "29990120030000_koala_memory_episodes";
const meetingTables = [
  "meeting_sessions",
  "meeting_calendar_authorizations",
  "meeting_calendar_rules",
];

function copyInstalledHistory(destination: string) {
  mkdirSync(destination);
  cpSync(join(migrations, "migration_lock.toml"), join(destination, "migration_lock.toml"));
  const hash = createHash("sha256");
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !NOVEMBER_20_UPSTREAM_MIGRATIONS.has(entry.name) &&
        !merged.includes(entry.name) &&
        entry.name <= installedHead,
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
  // History is immutable: names and SQL bytes are pinned to 38afef01f.
  expect(names.length).toBe(408);
  expect(names.at(-1)).toBe(installedHead);
  expect(hash.digest("hex")).toBe(
    "bd9bde258c15838e0ab5cf3ff68682f17e5c02cd2854ab950e82d1102f719903",
  );
  return names;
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
    functions: (
      await admin.query(`SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
        p.prosecdef, p.proconfig, p.proacl::text AS acl
      FROM pg_proc p WHERE p.pronamespace='public'::regnamespace ORDER BY 1,2`)
    ).rows,
  };
}

// What the upgrade must leave exactly as it was.
async function snapshot(admin: Client) {
  const rows = async (sql: string) => (await admin.query(sql)).rows;
  return {
    memories: await rows(
      `SELECT id,"spaceId","userId","botId",scope,path,content,revision FROM memory_documents ORDER BY id`,
    ),
    artifacts: await rows(`SELECT id,"spaceId",name,"storageKey",hash FROM artifacts ORDER BY id`),
    members: await rows(`SELECT "spaceId","userId",role FROM space_members ORDER BY 1,2`),
    clients: await rows(
      `SELECT id,"spaceId",name,"createdByUserId" FROM koala_clients ORDER BY id`,
    ),
    practices: await rows(
      `SELECT id,"spaceId","clientId",title,status,"createdByUserId" FROM koala_practices ORDER BY id`,
    ),
    practiceMembers: await rows(
      `SELECT "spaceId","practiceId","userId",role,"removedAt" FROM koala_practice_members ORDER BY 2,3`,
    ),
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "upgrades the installed 38afef01f fork with the meeting tables behind the Koala barriers",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "koala-meeting-upgrade-"));
    const old = join(dir, "38afef01f");
    const cleanup: (() => Promise<void>)[] = [];
    try {
      const installed = copyInstalledHistory(old);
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
      for (const table of meetingTables)
        expect(
          (await admin.query("SELECT to_regclass($1) AS t", [`public.${table}`])).rows[0].t,
        ).toBeNull();
      // Invented data of an installed copy: a company, its people, a memory, a file, a practice.
      await admin.query(`INSERT INTO "user" (id,name,email,"updatedAt") VALUES
        ('mu-owner','Titolare inventato','mu-owner@example.test',now()),
        ('mu-member','Persona inventata','mu-member@example.test',now())`);
      await admin.query(
        `INSERT INTO organization (id,name,slug,"createdAt") VALUES ('mu-org','Azienda inventata','mu-org',now())`,
      );
      await admin.query(
        `INSERT INTO spaces (id,"organizationId",name) VALUES ('mu-space','mu-org','Azienda inventata')`,
      );
      await admin.query(`INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES
        ('mu-m1','mu-org','mu-owner','owner',now()),('mu-m2','mu-org','mu-member','member',now())`);
      await admin.query(`INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES
        ('mu-s1','mu-space','mu-org','mu-owner','owner',now()),('mu-s2','mu-space','mu-org','mu-member','member',now())`);
      await admin.query(`INSERT INTO memory_documents (id,"spaceId","userId",scope,path,content,"updatedAt")
        VALUES ('mu-memory','mu-space','mu-owner','space','MEMORY.md','Regola inventata dello spazio.',now())`);
      await admin.query(`INSERT INTO artifacts (id,"spaceId","userId",name,"mimeType",size,hash,"storageKey")
        VALUES ('mu-file','mu-space','mu-owner','inventato.txt','text/plain',4,'0000','mu-storage')`);
      await admin.query(`INSERT INTO koala_clients (id,"spaceId",name,"createdByUserId")
        VALUES ('mu-client','mu-space','Cliente inventato','mu-owner')`);
      await admin.query(`INSERT INTO koala_practices (id,"spaceId","clientId",title,"createdByUserId")
        VALUES ('mu-practice','mu-space','mu-client','Pratica inventata','mu-owner')`);
      const before = await snapshot(admin);
      expect(before.practiceMembers).toHaveLength(1);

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
          `SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY 1`,
        )
      ).rows.map((row) => row.migration_name as string);
      // The upstream meeting migrations are older than the fork's: they still apply, exactly once,
      // with every later migration of the fork (memoria fase 3 and what follows).
      const pending = readdirSync(migrations, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !installed.includes(entry.name))
        .map((entry) => entry.name)
        .sort();
      expect(pending).toEqual(expect.arrayContaining(merged));
      expect(applied.filter((name) => !installed.includes(name))).toEqual(pending);
      expect(new Set(applied).size).toBe(applied.length);
      expect(await snapshot(admin)).toEqual(before);
      expect(await catalog(admin)).toEqual(reference);

      // The meeting tables carry the fork's agent barrier on top of their upstream policies.
      const policies = (await catalog(admin)).policies;
      for (const table of meetingTables) {
        const barrier = policies.find(
          (p) => p.tablename === table && p.policyname === "koala_access_visibility",
        );
        expect(barrier, table).toMatchObject({ permissive: "RESTRICTIVE" });
        expect(barrier?.qual, table).toContain("koala_visible_bots()");
      }

      const runtime = createDb(upgraded.runtimeUrl, { encryptContent: false });
      cleanup.unshift(() => runtime.pool.end());
      await koalaAssertAccessCoverage(runtime.prisma);
      await koalaAssertChatCoverage(runtime.prisma);

      // Phase 1 and 2 still hold: the practice stays with whoever may see it, nothing is widened.
      const app = new Client({ connectionString: upgraded.runtimeUrl });
      await app.connect();
      cleanup.unshift(() => app.end());
      const as = async (userId: string) => {
        await app.query(
          "SELECT set_config('app.space_id','mu-space',false), set_config('app.user_id',$1,false)",
          [userId],
        );
        return {
          practices: (await app.query("SELECT id FROM koala_practices")).rows,
          memories: (await app.query("SELECT id FROM memory_documents")).rows,
          artifacts: (await app.query("SELECT id FROM artifacts")).rows,
          meetings: (await app.query("SELECT id FROM meeting_sessions")).rows,
        };
      };
      expect(await as("mu-owner")).toEqual({
        practices: [{ id: "mu-practice" }],
        memories: [{ id: "mu-memory" }],
        artifacts: [{ id: "mu-file" }],
        meetings: [],
      });
      expect(await as("mu-member")).toEqual({
        practices: [],
        memories: [{ id: "mu-memory" }],
        artifacts: [{ id: "mu-file" }],
        meetings: [],
      });
      expect(
        (
          await admin.query(
            "SELECT has_function_privilege('rakazo_app','public.koala_refresh_barriers(text[])','EXECUTE') AS allowed",
          )
        ).rows[0].allowed,
      ).toBe(false);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  300_000,
);
