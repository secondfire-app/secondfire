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
const refresh = "29990119110000_koala_refresh_barriers";
const lastFork = "29990119100000_koala_look_twins";
const backdated = new Set([
  "20261208120300_run_computer_use",
  "20261208120400_subagent_request_origin",
  "20261215120000_subagent_reply_delivery",
]);

// Histories are immutable. Pin names AND SQL bytes so this also runs in a shallow checkout.
function copyHistory(destination: string, beforeMerge: boolean) {
  mkdirSync(destination);
  cpSync(join(migrations, "migration_lock.toml"), join(destination, "migration_lock.toml"));
  const hash = createHash("sha256");
  const lastOfficial = beforeMerge
    ? "20261223120000_drop_signup_settings_columns"
    : "20261230120000_model_sign_in_measurement";
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) =>
      name.startsWith("2999")
        ? name <= lastFork
        : name <= lastOfficial &&
          name !== "20261230120000_meeting_sessions" &&
          !(beforeMerge && backdated.has(name)),
    )
    .sort();
  for (const name of names) {
    cpSync(join(migrations, name), join(destination, name), { recursive: true });
    hash
      .update(name)
      .update("\0")
      .update(readFileSync(join(destination, name, "migration.sql")))
      .update("\0");
  }
  expect(names.length).toBe(beforeMerge ? 380 : 401);
  expect(hash.digest("hex")).toBe(
    beforeMerge
      ? "61a3240a46ad2b08db2364faca07c8d6b19f0117e7fb3c442395cd7e7506458d"
      : "5859636b6faea184fc23ded45d607f9990f3c4a6c01c6832b4de45e661cfbb45",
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
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "renews upstream references on the installed 85cc46874 fork and preserves fresh-install RLS",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "koala-upgrade-"));
    const old = join(dir, "85cc46874");
    const merged = join(dir, "9002f173b");
    const cleanup: (() => Promise<void>)[] = [];
    try {
      copyHistory(old, true);
      copyHistory(merged, false);
      const fresh = await createIsolatedKoalaDatabase(merged);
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
      const runtime = createDb(upgraded.runtimeUrl, { encryptContent: false });
      cleanup.unshift(() => runtime.pool.end());
      const access = () => koalaAssertAccessCoverage(runtime.prisma);
      const chats = () => koalaAssertChatCoverage(runtime.prisma);
      const deploy = () =>
        deployMigrations({
          migrationUrl: upgraded.migrationUrl,
          migrationsDir: merged,
          dbPackageDir,
        });
      await access();
      await chats();
      await deploy();
      await deploy(); // Release the upstream expand/contract migrations held on the first run.
      await expect(access()).rejects.toThrow(
        "Koala access barrier missing for: mcp_oauth_sessions",
      );
      await chats();

      cpSync(join(migrations, refresh), join(merged, refresh), { recursive: true });
      await deployMigrations({
        migrationUrl: fresh.migrationUrl,
        migrationsDir: merged,
        dbPackageDir,
      });
      expect(await catalog(freshAdmin)).toEqual(reference);
      await deploy();
      await access();
      await chats();
      expect(await catalog(admin)).toEqual(reference);
      const renewal = readFileSync(join(migrations, refresh, "migration.sql"), "utf8");
      // The owner's one-off repair supplied the old name and row-by-row function.
      const legacy = readFileSync(
        join(migrations, "29990109000000_koala_access_barrier/migration.sql"),
        "utf8",
      );
      const historicalBuilder = legacy.match(/^DO \$\$[\s\S]*?^END \$\$;/m)![0];
      await admin.query("DROP POLICY koala_access_visibility ON mcp_oauth_sessions");
      await admin.query(historicalBuilder);
      await access();
      expect(
        (await catalog(admin)).policies.find(
          (p) => p.tablename === "mcp_oauth_sessions" && p.policyname === "koala_access_visibility",
        )?.qual,
      ).toContain("koala_can_see_bot");
      await admin.query(renewal);
      await admin.query(renewal);
      expect(await catalog(admin)).toEqual(reference);

      // Exercise discovery even when the merge changes both chat and access references.
      await admin.query(`CREATE TABLE upgrade_barrier_rows ("botId" text, "threadId" text, "createdAt" timestamp, "runId" text);
      CREATE POLICY upstream_visibility ON upgrade_barrier_rows USING (false)`);
      await expect(access()).rejects.toThrow("upgrade_barrier_rows");
      await expect(chats()).rejects.toThrow("upgrade_barrier_rows");
      await admin.query("SELECT public.koala_refresh_barriers('{}')");
      await access();
      await chats();
      await admin.query(`ALTER TABLE upgrade_barrier_rows ADD COLUMN "sourceMessageId" text`);
      await admin.query("SELECT public.koala_refresh_barriers('{}')");
      expect(
        (await catalog(admin)).policies.find(
          (p) =>
            p.tablename === "upgrade_barrier_rows" &&
            p.policyname === "koala_chats_parent_visibility",
        )?.qual,
      ).toContain('"sourceMessageId"');
      await admin.query('ALTER TABLE upgrade_barrier_rows ADD COLUMN "sourceThreadId" text');
      await admin.query("SELECT public.koala_refresh_barriers('{}')");
      const policies = (await catalog(admin)).policies.filter(
        (row) => row.tablename === "upgrade_barrier_rows",
      );
      const rule = (name: string) => policies.find((row) => row.policyname === name);
      expect(rule("upstream_visibility")?.qual).toBe("false");
      expect(rule("koala_chats_source_visibility")?.qual).toContain("koala_chats_readable_threads");
      expect(rule("koala_chats_visibility")?.qual).toContain("koala_chats_read_windows");
      expect(rule("koala_chats_parent_visibility")?.qual).toContain('"sourceMessageId"');
      expect(rule("koala_chats_update")?.with_check).toContain('"runId"');
      expect(rule("koala_chats_insert")?.with_check).toContain("koala_chats_writable_threads");
      expect(rule("koala_access_tenant")).toBeUndefined();
      const privileges = await admin.query(
        "SELECT has_function_privilege('rakazo_app','public.koala_refresh_barriers(text[])','EXECUTE') AS allowed",
      );
      expect(privileges.rows[0].allowed).toBe(false);
    } finally {
      try {
        for (const release of cleanup) await release();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  },
  180_000,
);
