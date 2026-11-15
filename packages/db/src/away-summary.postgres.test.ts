import { readFileSync } from "node:fs";
import { Client, types } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  acknowledgeAwaySummary,
  readAwaySummaryCandidates,
  readAwaySummaryCursor,
} from "./away-summary.js";
import type { Prisma, PrismaClient } from "./client.js";

// Only invented rows, in a disposable schema and an explicitly opted-in database.
const suite = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;
suite("Koala away summary (PostgreSQL)", () => {
  const schema = `koala_away_${process.pid}`;
  const role = `${schema}_reader`;
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    types: {
      getTypeParser: (oid, format) =>
        oid === 1114 ? (value: string) => new Date(`${value}Z`) : types.getTypeParser(oid, format),
    },
  });
  const actor = { userId: "alice", spaceId: "one" };
  const now = new Date("2026-11-15T12:00:00Z");
  const prisma = {
    $queryRaw: async (sql: Prisma.Sql) =>
      (
        await client.query(
          sql.text,
          sql.values.map((value) => (value instanceof Date ? value.toISOString() : value)),
        )
      ).rows,
  } as Pick<PrismaClient, "$queryRaw">;
  const migration = () =>
    readFileSync(
      new URL(
        "../prisma/migrations/29990103000000_koala_away_summary/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
  beforeAll(async () => {
    await client.connect();
    await client.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}"`);
    await client.query(`CREATE TABLE "user" (id text PRIMARY KEY);
      CREATE TABLE spaces (id text PRIMARY KEY);
      CREATE TABLE bots (id text PRIMARY KEY, "archivedAt" timestamp);
      CREATE TABLE threads (id text PRIMARY KEY, "spaceId" text);
      CREATE TABLE messages (id text PRIMARY KEY, "threadId" text, "runId" text, role text, "authorUserId" text, "createdAt" timestamp, seq int);
      CREATE TABLE runs (id text PRIMARY KEY, "spaceId" text, "userId" text, "botId" text, "threadId" text, status text, trigger text, "sourceMessageId" text, "completedAt" timestamp, "updatedAt" timestamp);
      CREATE INDEX ON messages ("runId", seq);
      CREATE FUNCTION app_rls_bypass() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$`);
    await client.query(migration());
    await client.query(migration());
    await client.query(
      `CREATE ROLE "${role}" NOLOGIN; GRANT USAGE ON SCHEMA "${schema}" TO "${role}"; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${role}"`,
    );
  });
  beforeEach(async () => {
    await client.query(
      'RESET ROLE; TRUNCATE "user", spaces, bots, threads, messages, runs, koala_away_summary_reads CASCADE',
    );
    await client.query(
      `INSERT INTO "user" VALUES ('alice'),('bob'); INSERT INTO spaces VALUES ('one'),('two'); INSERT INTO bots VALUES ('agent',NULL); INSERT INTO threads VALUES ('chat','one'),('another-chat','one'),('other-space','two')`,
    );
  });
  afterAll(async () => {
    await client.query(
      `RESET ROLE; DROP SCHEMA IF EXISTS "${schema}" CASCADE; DROP ROLE IF EXISTS "${role}"`,
    );
    await client.end();
  });
  const run = async (
    id: string,
    options: {
      user?: string;
      space?: string;
      status?: string;
      trigger?: string;
      at?: string;
      source?: string;
    } = {},
  ) => {
    await client.query("INSERT INTO runs VALUES ($1,$2,$3,'agent','chat',$4,$5,$6,$7,$7)", [
      id,
      options.space ?? "one",
      options.user ?? "alice",
      options.status ?? "completed",
      options.trigger ?? "routine",
      options.source ?? null,
      options.at ?? "2026-11-15T11:00:00Z",
    ]);
  };
  const message = (
    id: string,
    at: string,
    user = "alice",
    thread = "another-chat",
    role = "user",
  ) =>
    client.query("INSERT INTO messages VALUES ($1,$2,NULL,$3,$4,$5,1)", [
      id,
      thread,
      role,
      user,
      at,
    ]);
  const get = async () => {
    const cursor = await readAwaySummaryCursor(prisma, actor, now);
    return readAwaySummaryCandidates(prisma, actor, cursor, now);
  };
  it("never returns another person's work or another space", async () => {
    await run("mine");
    await run("other-person", { user: "bob" });
    await run("other-space", { space: "two" });
    expect((await get()).map((row) => row.id)).toEqual(["mine"]);
  });
  it("uses owner-started semantics, including follow-ups, and hides service triggers", async () => {
    await message("written", "2026-11-15T09:00:00Z");
    for (const trigger of ["user", "call_end", "tickets", "helper", "helper_result"])
      await run(trigger, { trigger });
    await run("owner-follow-up", { trigger: "follow_up", source: "written" });
    for (const trigger of ["routine", "webhook", "messaging", "bot_message", "spawn", "follow_up"])
      await run(`outside-${trigger}`, { trigger });
    expect((await get()).map((row) => row.id).sort()).toEqual([
      "outside-bot_message",
      "outside-follow_up",
      "outside-messaging",
      "outside-routine",
      "outside-spawn",
      "outside-webhook",
    ]);
  });
  it.each([5, 15])(
    "excludes work if the person wrote %i minutes before its outcome, even in another chat",
    async (minutes) => {
      await run("recent");
      await message(
        "written",
        new Date(Date.parse("2026-11-15T11:00:00Z") - minutes * 60_000).toISOString(),
      );
      expect(await get()).toEqual([]);
    },
  );
  it("uses the last message BEFORE each outcome; later messages and other people/spaces do not hide it", async () => {
    await run("eligible");
    await message("old", "2026-11-15T10:44:59Z");
    await message("later", "2026-11-15T11:01:00Z");
    await message("peer", "2026-11-15T10:59:00Z", "bob");
    await message("elsewhere", "2026-11-15T10:59:00Z", "alice", "other-space");
    expect((await get()).map((row) => row.id)).toEqual(["eligible"]);
  });
  it("uses completion or pause time and only shows the three outcome groups", async () => {
    for (const status of [
      "completed",
      "failed",
      "waiting_input",
      "waiting_takeover",
      "running",
      "queued",
      "cancelled",
    ])
      await run(status, { status });
    expect((await get()).map((row) => row.id).sort()).toEqual([
      "completed",
      "failed",
      "waiting_input",
      "waiting_takeover",
    ]);
    await message("active-while-pausing", "2026-11-15T11:56:00Z");
    await client.query(
      `UPDATE runs SET "updatedAt"='2026-11-15T11:59:00Z' WHERE status='waiting_input'`,
    );
    expect((await get()).map((row) => row.id)).not.toContain("waiting_input");
  });
  it("limits the first summary to seven days and excludes future outcomes", async () => {
    await run("old", { at: "2026-11-08T11:59:00Z" });
    await run("recent");
    await run("future", { at: "2026-11-15T13:00:00Z" });
    expect((await get()).map((row) => row.id)).toEqual(["recent"]);
  });
  it("acknowledges finished work while retaining pending permissions until answered", async () => {
    await run("done");
    await run("failed", { status: "failed" });
    await run("permission", { status: "waiting_input" });
    await acknowledgeAwaySummary(prisma, actor, now);
    expect((await get()).map((row) => row.id)).toEqual(["permission"]);
    await client.query(`UPDATE runs SET status='running' WHERE id='permission'`);
    expect(await get()).toEqual([]);
    await client.query(
      `UPDATE runs SET status='completed', "completedAt"='2026-11-15T12:01:00Z' WHERE id='permission'`,
    );
    const later = new Date("2026-11-15T12:02:00Z");
    expect(
      (
        await readAwaySummaryCandidates(
          prisma,
          actor,
          await readAwaySummaryCursor(prisma, actor, later),
          later,
        )
      ).map((row) => row.id),
    ).toEqual(["permission"]);
  });
  it("acknowledges without permissions, persists independently per person and space, and never moves backwards", async () => {
    await run("done");
    await acknowledgeAwaySummary(prisma, actor, now);
    await acknowledgeAwaySummary(prisma, actor, new Date("2026-11-15T10:00:00Z"));
    expect(await get()).toEqual([]);
    expect((await readAwaySummaryCursor(prisma, actor, now)).since).toEqual(now);
    expect(
      (await readAwaySummaryCursor(prisma, { ...actor, userId: "bob" }, now)).acknowledged,
    ).toBe(false);
    expect(
      (await readAwaySummaryCursor(prisma, { ...actor, spaceId: "two" }, now)).acknowledged,
    ).toBe(false);
    await client.query(migration());
    expect((await readAwaySummaryCursor(prisma, actor, now)).since).toEqual(now);
  });
  it("returns nothing when no work qualifies", async () => {
    expect(await get()).toEqual([]);
  });
  it("reads at most 200 candidates, prioritizing unresolved work", async () => {
    await client.query(
      `INSERT INTO runs SELECT 'done-'||n, 'one','alice','agent','chat','completed','routine',NULL,'2026-11-15T11:00:00Z','2026-11-15T11:00:00Z' FROM generate_series(1,250) n`,
    );
    await run("waiting", { status: "waiting_input", at: "2026-11-14T11:00:00Z" });
    const rows = await get();
    expect(rows).toHaveLength(200);
    expect(rows.some((row) => row.id === "waiting")).toBe(true);
  });
  it("enforces row security for reads and writes", async () => {
    await acknowledgeAwaySummary(prisma, actor, now);
    await acknowledgeAwaySummary(prisma, { ...actor, userId: "bob" }, now);
    await client.query(`SET ROLE "${role}"`);
    await client.query(
      "SELECT set_config('app.space_id','one',false), set_config('app.user_id','alice',false)",
    );
    expect((await client.query('SELECT "userId" FROM koala_away_summary_reads')).rows).toEqual([
      { userId: "alice" },
    ]);
    await expect(
      acknowledgeAwaySummary(prisma, { ...actor, userId: "bob" }, now),
    ).rejects.toMatchObject({ code: "42501" });
    await client.query("SELECT set_config('app.space_id','two',false)");
    expect((await client.query("SELECT * FROM koala_away_summary_reads")).rows).toEqual([]);
  });
  it.each(["user", "spaces"])("deletes read state with its %s", async (table) => {
    await acknowledgeAwaySummary(prisma, actor, now);
    await client.query(`DELETE FROM "${table}" WHERE id=$1`, [table === "user" ? "alice" : "one"]);
    expect((await client.query("SELECT * FROM koala_away_summary_reads")).rows).toEqual([]);
  });
  it("provides indexes for candidate outcomes and recent authored messages", async () => {
    await client.query("SET enable_seqscan=off");
    const runs = await client.query(
      `EXPLAIN SELECT id FROM runs WHERE "spaceId"='one' AND "userId"='alice' AND status IN ('completed','failed','waiting_input','waiting_takeover') ORDER BY (CASE WHEN status IN ('waiting_input','waiting_takeover') THEN "updatedAt" ELSE "completedAt" END) DESC LIMIT 200`,
    );
    const messages = await client.query(
      `EXPLAIN SELECT id FROM messages WHERE role='user' AND "authorUserId"='alice' AND "createdAt">'2026-11-15T10:45:00Z'`,
    );
    expect(JSON.stringify(runs.rows)).toContain("koala_away_runs_idx");
    expect(JSON.stringify(messages.rows)).toContain("koala_away_authored_messages_idx");
    await client.query("RESET enable_seqscan");
  });
});
