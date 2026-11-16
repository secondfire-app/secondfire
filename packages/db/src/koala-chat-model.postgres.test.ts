import { readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Explicit opt-in: this suite creates only invented rows in its own disposable schema.
const url = process.env.VERIFY_DATABASE ? process.env.DATABASE_URL : undefined;
const suite = url ? describe : describe.skip;
suite("Koala chat model migration (PostgreSQL)", () => {
  const schema = `koala_chat_test_${process.pid}`;
  const role = `${schema}_reader`;
  const db = new Client({ connectionString: process.env.DATABASE_MIGRATION_URL ?? url });
  const migration = readFileSync(
    new URL(
      "../prisma/migrations/29990102000000_koala_chat_model_preferences/migration.sql",
      import.meta.url,
    ),
    "utf8",
  );
  beforeAll(async () => {
    await db.connect();
    await db.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}"`);
    await db.query(
      'CREATE TABLE "user" (id TEXT PRIMARY KEY); CREATE TABLE bots (id TEXT PRIMARY KEY); CREATE TABLE chat_groups (id TEXT PRIMARY KEY); CREATE FUNCTION app_rls_bypass() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$',
    );
    await db.query(migration);
    await db.query(migration);
    await db.query(
      `CREATE ROLE "${role}" NOLOGIN; GRANT USAGE ON SCHEMA "${schema}" TO "${role}"; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${role}"`,
    );
  });
  beforeEach(async () => {
    await db.query('RESET ROLE; TRUNCATE "user", bots, chat_groups CASCADE');
    await db.query(
      `INSERT INTO "user" VALUES ('alice'), ('bob'); INSERT INTO bots VALUES ('agent'); INSERT INTO chat_groups VALUES ('group')`,
    );
  });
  afterAll(async () => {
    await db.query(`RESET ROLE; DROP SCHEMA "${schema}" CASCADE; DROP ROLE IF EXISTS "${role}"`);
    await db.end();
  });
  const insert = (id: string, user: string, bot: string | null, group: string | null) =>
    db.query(
      'INSERT INTO koala_chat_model_preferences (id,"userId","spaceId","botId","groupId",provider,"modelId","updatedAt") VALUES ($1,$2,\'space\',$3,$4,\'fixture\',\'model\',now())',
      [id, user, bot, group],
    );
  it("replays the migration without changing existing tables", async () => {
    await insert("one", "alice", "agent", null);
    await db.query(migration);
    expect(
      (await db.query("SELECT count(*)::int AS count FROM koala_chat_model_preferences")).rows[0]
        .count,
    ).toBe(1);
    expect(
      (
        await db.query(
          "SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name='bots'",
          [schema],
        )
      ).rows,
    ).toEqual([{ column_name: "id" }]);
  });
  it("enforces exactly one target and one choice per person and target", async () => {
    await expect(insert("none", "alice", null, null)).rejects.toMatchObject({ code: "23514" });
    await expect(insert("both", "alice", "agent", "group")).rejects.toMatchObject({
      code: "23514",
    });
    await insert("one", "alice", "agent", null);
    await expect(insert("duplicate", "alice", "agent", null)).rejects.toMatchObject({
      code: "23505",
    });
    await insert("other", "bob", "agent", null);
    await insert("group-one", "alice", null, "group");
    await expect(insert("group-duplicate", "alice", null, "group")).rejects.toMatchObject({
      code: "23505",
    });
  });
  it.each(["user", "bots", "chat_groups"])("cascades when %s is deleted", async (table) => {
    await insert("agent-one", "alice", "agent", null);
    await insert("group-one", "alice", null, "group");
    await db.query(`DELETE FROM "${table}" WHERE id=$1`, [
      table === "user" ? "alice" : table === "bots" ? "agent" : "group",
    ]);
    expect(
      (await db.query("SELECT count(*)::int AS count FROM koala_chat_model_preferences")).rows[0]
        .count,
    ).toBe(table === "user" ? 0 : 1);
  });
  it("isolates people and spaces with row-level security", async () => {
    await insert("alice-row", "alice", "agent", null);
    await insert("bob-row", "bob", "agent", null);
    await db.query(`SET ROLE "${role}"`);
    await db.query(
      "SELECT set_config('app.user_id','alice',false), set_config('app.space_id','space',false)",
    );
    expect((await db.query("SELECT id FROM koala_chat_model_preferences")).rows).toEqual([
      { id: "alice-row" },
    ]);
    await expect(insert("foreign", "bob", null, "group")).rejects.toMatchObject({ code: "42501" });
    await db.query("SELECT set_config('app.space_id','other-space',false)");
    expect((await db.query("SELECT id FROM koala_chat_model_preferences")).rows).toEqual([]);
  });
});
