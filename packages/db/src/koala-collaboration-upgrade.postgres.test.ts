import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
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
import { koalaAssertChatCoverage } from "./koala-chats-coverage.js";
import { koalaCanonicalPolicies } from "./koala-policy-text.test-support.js";
import { NOVEMBER_20_UPSTREAM_MIGRATIONS } from "./koala-upstream-history.test-support.js";

const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
// The fork at cb66d23cd, installable today: memoria fasi 1, 2 e 3 with the Rakazo update of
// 19/11 and the memory map, coloured koala and Italian texts (415 migrations, as at 9679f8fe3).
const installed = "29990121000000_koala_memory_search";
const phaseFive = [
  "29990122000000_koala_approvals",
  "29990122010000_koala_procedure_versions",
  "29990122020000_koala_lessons",
  "29990122030000_koala_work_loops",
  "29990122040000_koala_outcomes_events",
  "29990122050000_koala_installed_rules",
  "29990122060000_koala_turn_loops",
  "29990122070000_koala_practice_emails",
  "29990122080000_koala_pending_codes",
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
        entry.name <= installed,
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
  // History is immutable: names and SQL bytes are pinned to cb66d23cd (identical to 9679f8fe3).
  expect(names.length).toBe(415);
  expect(hash.digest("hex")).toBe(
    "571a3594267ab398246b68a380c6f81f60f7082d25a04a46e2fd4192689b2256",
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

// What the upgrade must leave exactly as it was: every row of the tables fase 5 builds on.
async function snapshot(admin: Client) {
  const rows = async (sql: string) => (await admin.query(sql)).rows;
  return {
    skills: await rows(
      `SELECT id,"spaceId","userId",name,description,content,source FROM agent_skills ORDER BY id`,
    ),
    effects: await rows(
      `SELECT id,"runId",kind,"idempotencyKey",status,request,result FROM external_effects ORDER BY id`,
    ),
    runs: await rows(`SELECT id,status,trigger,"userId" FROM runs ORDER BY id`),
    decisions: await rows(
      `SELECT id,"userId","spaceId",purpose,outcome,reason,"inputTokens" FROM koala_model_decisions ORDER BY id`,
    ),
    facts: await rows(`SELECT * FROM koala_memory_facts ORDER BY id`),
    derivations: await rows(`SELECT * FROM koala_memory_derivations ORDER BY id`),
    checks: await rows(`SELECT id,situation,"expectedRule",revision FROM koala_checks ORDER BY id`),
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "upgrades the installed cb66d23cd fork to memoria fase 5 without touching a row",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "koala-collaboration-upgrade-"));
    const old = join(dir, "cb66d23cd");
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
        (await admin.query("SELECT to_regclass('public.koala_approvals') AS t")).rows[0].t,
      ).toBeNull();
      // Invented data of an existing installation: a company, an agent with a run, a skill,
      // an action approved before named approvals existed, a gateway decision, a check, a fact.
      await admin.query(`INSERT INTO "user" (id,name,email,"updatedAt") VALUES
        ('up5-owner','Titolare inventato','up5-owner@example.test',now()),
        ('up5-member','Persona inventata','up5-member@example.test',now())`);
      await admin.query(
        `INSERT INTO organization (id,name,slug,"createdAt") VALUES ('up5-org','Azienda inventata','up5-org',now())`,
      );
      await admin.query(
        `INSERT INTO spaces (id,"organizationId",name) VALUES ('up5-space','up5-org','Azienda inventata')`,
      );
      await admin.query(`INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES
        ('up5-m1','up5-org','up5-owner','owner',now()),('up5-m2','up5-org','up5-member','member',now())`);
      await admin.query(`INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES
        ('up5-s1','up5-space','up5-org','up5-owner','owner',now()),('up5-s2','up5-space','up5-org','up5-member','member',now())`);
      await admin.query(`INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt")
        VALUES ('up5-bot','up5-space','up5-owner','Agente inventato','ink',now())`);
      await admin.query(`INSERT INTO threads (id,"spaceId","userId","primaryBotId")
        VALUES ('up5-thread','up5-space','up5-owner','up5-bot')`);
      await admin.query(`INSERT INTO tasks (id,"spaceId","userId","botId","threadId",prompt,status,"updatedAt")
        VALUES ('up5-task','up5-space','up5-owner','up5-bot','up5-thread','Compito inventato','running',now())`);
      await admin.query(`INSERT INTO runs (id,"spaceId","botId","threadId","taskId","userId",status,trigger,"updatedAt")
        VALUES ('up5-run','up5-space','up5-bot','up5-thread','up5-task','up5-owner','queued','user_message',now())`);
      await admin.query(`INSERT INTO external_effects (id,"spaceId","runId",kind,"idempotencyKey",status,request,"updatedAt")
        VALUES ('up5-effect','up5-space','up5-run','gmail_send_email','up5-key','approved','{"to":"x@example.test"}',now())`);
      await admin.query(`INSERT INTO agent_skills (id,"spaceId","userId",name,description,content,source,"updatedAt")
        VALUES ('up5-skill','up5-space','up5-owner','solleciti','Solleciti inventati','Testo inventato.','user',now())`);
      await admin.query(`INSERT INTO koala_model_decisions (id,"userId","spaceId",purpose,"dataClass",destination,
          "requestedProvider","requestedModel",outcome,"inputTokens")
        VALUES ('up5-decision','up5-owner','up5-space','risposta','non classificato','locale','local','finto','completed',12)`);
      await admin.query(`INSERT INTO koala_checks (id,"spaceId","botId",situation,"expectedRule","createdByUserId")
        VALUES ('up5-check','up5-space','up5-bot','Situazione inventata','Regola inventata.','up5-owner')`);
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
      expect(applied).toEqual(
        readdirSync(migrations, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && entry.name > installed)
          .map((entry) => entry.name)
          .sort(),
      );
      expect(applied).toEqual(expect.arrayContaining(phaseFive));
      expect(await snapshot(admin)).toEqual(before);
      // The new column of the gateway's log is empty on every existing row.
      expect(
        (
          await admin.query(
            `SELECT count(*)::int AS n FROM koala_model_decisions WHERE "loopId" IS NOT NULL`,
          )
        ).rows[0].n,
      ).toBe(0);
      // What exists stays active: the procedure is version 1, approved at installation, and
      // the event log says so for it and for the check.
      expect(
        (
          await admin.query(
            `SELECT version, change, status, origin, "approvedAtInstallation", content FROM koala_procedure_versions`,
          )
        ).rows,
      ).toEqual([
        {
          version: 1,
          change: "baseline",
          status: "active",
          origin: "system",
          approvedAtInstallation: true,
          content: "Testo inventato.",
        },
      ]);
      expect(
        (
          await admin.query(
            `SELECT event, "subjectKind", "subjectId" FROM koala_work_events WHERE event = 'approval.installation' ORDER BY 2`,
          )
        ).rows,
      ).toEqual([
        { event: "approval.installation", subjectKind: "check", subjectId: "up5-check" },
        { event: "approval.installation", subjectKind: "procedure", subjectId: "up5-skill" },
      ]);
      for (const table of [
        "koala_approvals",
        "koala_pending_approvals",
        "koala_lessons",
        "koala_work_loops",
        "koala_outcomes",
        "koala_exam_questions",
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
      // An action approved before named approvals existed still starts, once.
      const claimed = await runAsSystem(
        "upgrade test: the worker",
        () =>
          runtime.prisma.$executeRaw`UPDATE external_effects SET status = 'executing'
          WHERE id = 'up5-effect' AND status = 'approved'`,
      );
      expect(claimed).toBe(1);
      // No procedure of today stops working: the agent still reads it, as before.
      const owner = { spaceId: "up5-space", userId: "up5-owner" };
      const read = await runAsTenant({ ...owner, workPractices: [] }, () =>
        runtime.prisma.agentSkill.findMany({
          where: { spaceId: "up5-space", source: "user" },
          select: { id: true, name: true, content: true },
        }),
      );
      expect(read).toEqual([{ id: "up5-skill", name: "solleciti", content: "Testo inventato." }]);
      // The owner's change is approved by the owner: version 2, active.
      await runAsTenant(owner, () =>
        runtime.prisma.agentSkill.update({
          where: { id: "up5-skill" },
          data: { content: "Testo nuovo inventato." },
        }),
      );
      expect(
        (
          await admin.query(
            `SELECT version, change, status, origin FROM koala_procedure_versions WHERE "lineageId" = 'up5-skill' ORDER BY version`,
          )
        ).rows,
      ).toEqual([
        { version: 1, change: "baseline", status: "superseded", origin: "system" },
        { version: 2, change: "update", status: "active", origin: "person" },
      ]);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  300_000,
);
