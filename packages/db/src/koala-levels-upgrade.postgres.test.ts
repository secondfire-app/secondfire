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
import { koalaDocumentLevel, koalaLevelRules } from "./koala-data-levels.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
// The fork at 3cb782197 (20/11/2026): memoria fasi 1, 2, 3 e 5 and the memory keeper.
const installed = "29990123000000_koala_memory_keeper";
const levels = "29990124000000_koala_data_levels";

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
  // History is immutable: names and SQL bytes are pinned to 3cb782197.
  expect(names.length).toBe(425);
  expect(hash.digest("hex")).toBe(
    "4e4b1d18cac8152459d786cefe5e026ea694fe2cfead027137e32946d929c2d7",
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
    constraints: (
      await admin.query(`SELECT conrelid::regclass::text AS rel, conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint WHERE connamespace='public'::regnamespace AND conrelid::regclass::text LIKE 'koala_%'
      ORDER BY 1,2`)
    ).rows,
  };
}

// Every existing row of the tables the levels build on, the class column aside.
async function snapshot(admin: Client) {
  const rows = async (sql: string) => (await admin.query(sql)).rows;
  return {
    artifacts: await rows(
      `SELECT id,"spaceId","userId",name,"storageKey" FROM artifacts ORDER BY id`,
    ),
    decisions: await rows(
      `SELECT id,"userId","spaceId",purpose,destination,outcome,reason,"inputTokens" FROM koala_model_decisions ORDER BY id`,
    ),
    runs: await rows(`SELECT id,status,trigger,"userId" FROM runs ORDER BY id`),
    sources: await rows(`SELECT id,"artifactId",version FROM koala_source_versions ORDER BY id`),
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "upgrades the installed 3cb782197 fork to the three levels: unknown becomes Privato, nothing deleted",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "koala-levels-upgrade-"));
    const old = join(dir, "3cb782197");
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
        (await admin.query("SELECT to_regclass('public.koala_level_rules') AS t")).rows[0].t,
      ).toBeNull();
      // Invented data of an existing installation: a company with an uploaded file, a run and
      // two decisions of the gateway with the phase-1 class «non classificato».
      await admin.query(`INSERT INTO "user" (id,name,email,"updatedAt") VALUES
        ('lv-owner','Titolare inventato','lv-owner@example.test',now()),
        ('lv-member','Persona inventata','lv-member@example.test',now())`);
      await admin.query(
        `INSERT INTO organization (id,name,slug,"createdAt") VALUES ('lv-org','Azienda inventata','lv-org',now())`,
      );
      await admin.query(
        `INSERT INTO spaces (id,"organizationId",name) VALUES ('lv-space','lv-org','Azienda inventata')`,
      );
      await admin.query(`INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES
        ('lv-m1','lv-org','lv-owner','owner',now()),('lv-m2','lv-org','lv-member','member',now())`);
      await admin.query(`INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES
        ('lv-s1','lv-space','lv-org','lv-owner','owner',now()),('lv-s2','lv-space','lv-org','lv-member','member',now())`);
      await admin.query(`INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt")
        VALUES ('lv-bot','lv-space','lv-owner','Agente inventato','ink',now())`);
      await admin.query(`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level)
        VALUES ('lv-grant','lv-space','lv-bot','everyone',NULL,'full')`);
      await admin.query(`INSERT INTO threads (id,"spaceId","userId","primaryBotId")
        VALUES ('lv-thread','lv-space','lv-owner','lv-bot')`);
      await admin.query(`INSERT INTO tasks (id,"spaceId","userId","botId","threadId",prompt,status,"updatedAt")
        VALUES ('lv-task','lv-space','lv-owner','lv-bot','lv-thread','Compito inventato','running',now())`);
      await admin.query(`INSERT INTO runs (id,"spaceId","botId","threadId","taskId","userId",status,trigger,"updatedAt")
        VALUES ('lv-run','lv-space','lv-bot','lv-thread','lv-task','lv-owner','queued','user',now())`);
      await admin.query(`INSERT INTO artifacts (id,"spaceId","userId","botId",name,"mimeType",size,hash,"storageKey")
        VALUES ('lv-file','lv-space','lv-member','lv-bot','nota.txt','text/plain',5,'h','k')`);
      await admin.query(`INSERT INTO koala_model_decisions (id,"userId","spaceId",purpose,"dataClass",destination,
          "requestedProvider","requestedModel",outcome,"inputTokens") VALUES
        ('lv-decision-1','lv-owner','lv-space','risposta','non classificato','locale','local','finto','completed',12),
        ('lv-decision-2','lv-owner','lv-space','permessi','non classificato','esterno','anthropic','finto','denied',NULL)`);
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
      expect(applied).toContain(levels);
      expect(applied).toEqual(
        readdirSync(migrations, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && entry.name > installed)
          .map((entry) => entry.name)
          .sort(),
      );
      // Nothing deleted, nothing else changed.
      expect(await snapshot(admin)).toEqual(before);
      // «Non classificato» is now Privato, the level of what nobody labelled.
      expect(
        (await admin.query(`SELECT id,"dataClass" FROM koala_model_decisions ORDER BY id`)).rows,
      ).toEqual([
        { id: "lv-decision-1", dataClass: "privato" },
        { id: "lv-decision-2", dataClass: "privato" },
      ]);
      // Three rules per existing space, every one «ammesso».
      expect(
        (
          await admin.query(
            `SELECT level, providers, "euOnly" FROM koala_level_rules WHERE "spaceId"='lv-space' ORDER BY koala_data_level_rank(level)`,
          )
        ).rows,
      ).toEqual([
        { level: "pubblico", providers: null, euOnly: false },
        { level: "privato", providers: null, euOnly: false },
        { level: "riservato", providers: null, euOnly: false },
      ]);
      for (const table of [
        "koala_artifact_levels",
        "koala_artifact_level_events",
        "koala_run_levels",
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
      // The file uploaded before the levels is Privato; its uploader may label it now.
      const member = { spaceId: "lv-space", userId: "lv-member" };
      const level = await runAsTenant(member, () =>
        koalaDocumentLevel(runtime.prisma, member, "lv-file"),
      );
      expect(level).toMatchObject({ level: "privato", chosen: false, canChange: true });
      const rules = await runAsTenant(member, () => koalaLevelRules(runtime.prisma, member));
      expect(rules).toMatchObject({ canChange: false });
      // A space created after the upgrade gets its three rules too.
      await admin.query(
        `INSERT INTO spaces (id,"organizationId",name) VALUES ('lv-space-2','lv-org','Seconda azienda inventata')`,
      );
      expect(
        (
          await admin.query(
            `SELECT count(*)::int AS n FROM koala_level_rules WHERE "spaceId"='lv-space-2'`,
          )
        ).rows[0].n,
      ).toBe(3);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  300_000,
);
