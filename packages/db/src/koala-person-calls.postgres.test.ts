import { readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const url = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
(url ? describe : describe.skip)("Koala person calls (PostgreSQL)", () => {
  const schema = `koala_calls_${process.pid}`;
  const role = `${schema}_reader`;
  const db = new Client({ connectionString: process.env.DATABASE_MIGRATION_URL ?? url });
  const migration = () =>
    readFileSync(
      new URL(
        "../prisma/migrations/29990105000000_koala_person_calls/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
  beforeAll(async () => {
    await db.connect();
    await db.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}"`);
    await db.query(`CREATE TABLE "user" (id TEXT PRIMARY KEY);
      CREATE TABLE spaces (id TEXT PRIMARY KEY);
      CREATE TABLE space_members ("spaceId" TEXT REFERENCES spaces ON DELETE CASCADE, "userId" TEXT REFERENCES "user" ON DELETE CASCADE, PRIMARY KEY ("spaceId", "userId"));
      CREATE TABLE threads (id TEXT PRIMARY KEY, "spaceId" TEXT REFERENCES spaces ON DELETE CASCADE);
      CREATE TABLE messages (id TEXT PRIMARY KEY, "threadId" TEXT REFERENCES threads ON DELETE CASCADE, seq INT);
      CREATE TABLE thread_reads ("threadId" TEXT, "spaceId" TEXT, "userId" TEXT, unread BOOLEAN, "lastReadSeq" INT);
      CREATE FUNCTION app_rls_bypass() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;`);
    await db.query(migration());
    await db.query(migration());
    const indexMigration = readFileSync(
      new URL(
        "../prisma/migrations/29990105010000_koala_person_calls_space_index/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await db.query(indexMigration);
    await db.query(indexMigration);
    const userIndex = readFileSync(
      new URL(
        "../prisma/migrations/29990105020000_koala_person_calls_user_index/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await db.query(userIndex);
    await db.query(userIndex);
    await db.query(
      `CREATE ROLE "${role}" NOLOGIN; GRANT USAGE ON SCHEMA "${schema}" TO "${role}"; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${role}"`,
    );
  });
  beforeEach(async () => {
    await db.query(`RESET ROLE; TRUNCATE "user", spaces, thread_reads CASCADE;
      INSERT INTO "user" VALUES ('alice'), ('bob'); INSERT INTO spaces VALUES ('one'), ('two');
      INSERT INTO space_members VALUES ('one','alice'), ('one','bob'), ('two','alice');
      INSERT INTO threads VALUES ('chat','one'), ('other-chat','two');
      INSERT INTO messages VALUES ('message','chat',1), ('other-message','other-chat',1);
      INSERT INTO thread_reads VALUES ('chat','one','alice',true,0);`);
  });
  afterAll(async () => {
    await db.query(
      `RESET ROLE; DROP SCHEMA IF EXISTS "${schema}" CASCADE; DROP ROLE IF EXISTS "${role}"`,
    );
    await db.end();
  });
  const insert = (user = "alice", space = "one", chat = "chat", message = "message") =>
    db.query(
      `INSERT INTO koala_person_calls ("spaceId","threadId","userId","messageId",ranges) VALUES ($1,$2,$3,$4,'[{"start":0,"end":4}]')`,
      [space, chat, user, message],
    );
  it("indexes every call by space and thread, including already read calls", async () => {
    const indexes = await db.query(
      "SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = 'koala_person_calls_space_thread_idx'",
      [schema],
    );
    expect(indexes.rows).toHaveLength(1);
    expect(indexes.rows[0].indexdef).toContain('("spaceId", "threadId")');
    expect(indexes.rows[0].indexdef).not.toContain("WHERE");
  });
  it("indexes all calls by user for cascading account deletion", async () => {
    const indexes = await db.query(
      "SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = 'koala_person_calls_user_idx'",
      [schema],
    );
    expect(indexes.rows).toHaveLength(1);
    expect(indexes.rows[0].indexdef).toContain('("userId")');
    expect(indexes.rows[0].indexdef).not.toContain("WHERE");
  });
  it("replays additively and deduplicates recipients of a message", async () => {
    await insert();
    await db.query(migration());
    await expect(insert()).rejects.toMatchObject({ code: "23505" });
    expect((await db.query("SELECT count(*)::int AS n FROM koala_person_calls")).rows[0].n).toBe(1);
  });
  it("limits direct reads to the caller's own space and identity", async () => {
    await insert();
    await insert("bob");
    await insert("alice", "two", "other-chat", "other-message");
    await db.query(`SET ROLE "${role}"`);
    await db.query(
      "SELECT set_config('app.space_id','one',false),set_config('app.user_id','alice',false)",
    );
    expect((await db.query('SELECT "userId","spaceId" FROM koala_person_calls')).rows).toEqual([
      { userId: "alice", spaceId: "one" },
    ]);
    await db.query("SELECT set_config('app.space_id','absent',false)");
    expect((await db.query("SELECT * FROM koala_person_calls")).rows).toEqual([]);
    await expect(insert("bob")).rejects.toMatchObject({ code: "42501" });
  });
  it("clears the call when read and never revives it on a later ordinary unread message", async () => {
    await insert();
    expect((await db.query('SELECT "readAt" FROM koala_person_calls')).rows[0].readAt).toBeNull();
    await db.query(`SET ROLE "${role}"`);
    await db.query(
      "SELECT set_config('app.space_id','one',false),set_config('app.user_id','alice',false)",
    );
    await db.query("UPDATE thread_reads SET unread=false");
    await db.query("UPDATE thread_reads SET unread=true");
    expect(
      (await db.query('SELECT "readAt" FROM koala_person_calls')).rows[0].readAt,
    ).toBeInstanceOf(Date);
  });
  it.each(["threads", "messages", "user", "spaces", "space_members"])(
    "cascades when %s is deleted",
    async (table) => {
      await insert();
      await db.query(`DELETE FROM "${table}"`);
      expect((await db.query("SELECT * FROM koala_person_calls")).rows).toEqual([]);
    },
  );
});
