import { readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const url = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
(url ? describe : describe.skip)("Koala checks migration (PostgreSQL)", () => {
  const schema = `koala_checks_${process.pid}`;
  const role = `${schema}_app`;
  const db = new Client({ connectionString: process.env.DATABASE_MIGRATION_URL ?? url });
  const migration = () =>
    readFileSync(
      new URL("../prisma/migrations/29990106000000_koala_checks/migration.sql", import.meta.url),
      "utf8",
    );
  beforeAll(async () => {
    await db.connect();
    await db.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}"`);
    await db.query(`CREATE TABLE "user" (id TEXT PRIMARY KEY);
      CREATE TABLE spaces (id TEXT PRIMARY KEY);
      CREATE TABLE bots (id TEXT PRIMARY KEY, "spaceId" TEXT NOT NULL REFERENCES spaces ON DELETE CASCADE);
      CREATE FUNCTION app_rls_bypass() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;`);
    await db.query(migration());
    await db.query(migration());
    await db.query(
      `CREATE ROLE "${role}" NOLOGIN NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA "${schema}" TO "${role}"; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${role}"`,
    );
  });
  beforeEach(async () => {
    await db.query(`RESET ROLE; TRUNCATE "user", spaces CASCADE;
      INSERT INTO "user" VALUES ('anna'), ('luca');
      INSERT INTO spaces VALUES ('one'), ('two');
      INSERT INTO bots VALUES ('admin', 'one'), ('other', 'two');`);
  });
  afterAll(async () => {
    await db.query(
      `RESET ROLE; DROP SCHEMA IF EXISTS "${schema}" CASCADE; DROP ROLE IF EXISTS "${role}"`,
    );
    await db.end();
  });
  const check = (id: string, space = "one", bot = "admin") =>
    db.query(
      `INSERT INTO koala_checks (id, "spaceId", "botId", situation, "expectedRule", "createdByUserId", "createdByName")
       VALUES ($1, $2, $3, 'Un cliente chiede uno sconto.', 'Chiedi a me prima.', 'anna', 'Anna')`,
      [id, space, bot],
    );
  const result = (id: string, checkId: string, status = "running", space = "one", bot = "admin") =>
    db.query(
      `INSERT INTO koala_check_results (id, "checkId", "spaceId", "botId", "checkRevision", "launchedByUserId", status, verdict)
       VALUES ($1, $2, $3, $4, 1, 'anna', $5, CASE WHEN $5 = 'done' THEN 'passed' END)`,
      [id, checkId, space, bot, status],
    );
  const asApp = async (space: string) => {
    await db.query(`SET ROLE "${role}"`);
    await db.query(
      "SELECT set_config('app.space_id', $1, false), set_config('app.user_id', 'anna', false)",
      [space],
    );
  };

  it("replays without duplicating tables, policies, indexes or triggers", async () => {
    await db.query(migration());
    const policies = await db.query(
      "SELECT policyname FROM pg_policies WHERE schemaname = $1 ORDER BY policyname",
      [schema],
    );
    expect(policies.rows.map((row) => row.policyname)).toEqual([
      "koala_check_results_system",
      "koala_check_results_tenant",
      "koala_checks_system",
      "koala_checks_tenant",
    ]);
    const triggers = await db.query(
      "SELECT count(*)::int AS n FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = $1::regnamespace AND t.tgname LIKE 'koala_check%' AND NOT t.tgisinternal",
      [schema],
    );
    expect(triggers.rows[0].n).toBe(2);
    const rls = await db.query(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = $1::regnamespace AND relname LIKE 'koala_check%' AND relkind = 'r' ORDER BY relname`,
      [schema],
    );
    expect(rls.rows).toEqual([
      { relname: "koala_check_results", relrowsecurity: true },
      { relname: "koala_checks", relrowsecurity: true },
    ]);
  });

  it("bounds the texts and the verdicts", async () => {
    await expect(
      db.query(
        `INSERT INTO koala_checks (id, "spaceId", "botId", situation, "expectedRule") VALUES ('x','one','admin',$1,'ok')`,
        ["a".repeat(2_001)],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db.query(
        `INSERT INTO koala_checks (id, "spaceId", "botId", situation, "expectedRule") VALUES ('x','one','admin','ok',$1)`,
        ["a".repeat(1_001)],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await check("c1");
    await expect(
      db.query(
        `INSERT INTO koala_check_results (id, "checkId", "spaceId", "botId", "checkRevision", status, response)
         VALUES ('r','c1','one','admin',1,'running',$1)`,
        ["a".repeat(8_001)],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(result("r", "c1", "done-ish")).rejects.toMatchObject({ code: "23514" });
  });

  it("keeps one open try per check text", async () => {
    await check("c1");
    await result("r1", "c1");
    await expect(result("r2", "c1", "queued")).rejects.toMatchObject({ code: "23505" });
    await db.query(
      `UPDATE koala_check_results SET status = 'done', verdict = 'failed' WHERE id = 'r1'`,
    );
    await result("r3", "c1");
  });

  it("refuses a check outside its agent's space and a result outside its check", async () => {
    await expect(check("c1", "one", "other")).rejects.toMatchObject({ code: "23514" });
    await check("c1");
    await check("c2", "two", "other");
    await expect(result("r1", "c1", "running", "two", "other")).rejects.toMatchObject({
      code: "23514",
    });
  });

  it("limits a non-administrator application role to its own space", async () => {
    await check("c1");
    await check("c2", "two", "other");
    await result("r1", "c1");
    await result("r2", "c2", "running", "two", "other");
    await asApp("one");
    expect((await db.query("SELECT id FROM koala_checks")).rows).toEqual([{ id: "c1" }]);
    expect((await db.query("SELECT id FROM koala_check_results")).rows).toEqual([{ id: "r1" }]);
    expect(
      (await db.query("UPDATE koala_checks SET active = false WHERE id = 'c2'")).rowCount,
    ).toBe(0);
    expect((await db.query("DELETE FROM koala_check_results WHERE id = 'r2'")).rowCount).toBe(0);
    await expect(check("c3", "two", "other")).rejects.toMatchObject({ code: "42501" });
    await db.query("SELECT set_config('app.space_id', '', false)");
    expect((await db.query("SELECT id FROM koala_checks")).rows).toEqual([]);
    await db.query("RESET ROLE");
  });

  it("goes with its agent and its space, and keeps the creator's name when the account goes", async () => {
    await check("c1");
    await result("r1", "c1", "done");
    await check("c2", "two", "other");
    await db.query(`DELETE FROM "user" WHERE id = 'anna'`);
    expect(
      (
        await db.query(
          `SELECT "createdByUserId", "createdByName" FROM koala_checks WHERE id = 'c1'`,
        )
      ).rows,
    ).toEqual([{ createdByUserId: null, createdByName: "Anna" }]);
    await db.query(`DELETE FROM bots WHERE id = 'admin'`);
    expect((await db.query("SELECT id FROM koala_checks")).rows).toEqual([{ id: "c2" }]);
    expect((await db.query("SELECT id FROM koala_check_results")).rows).toEqual([]);
    await db.query(`DELETE FROM spaces WHERE id = 'two'`);
    expect((await db.query("SELECT id FROM koala_checks")).rows).toEqual([]);
  });
});
