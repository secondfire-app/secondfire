import { readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("consultant additive migration and RLS", () => {
  const schema = `consultants_${process.pid}`;
  const role = `${schema}_reader`;
  const client = new Client({ connectionString: process.env.DATABASE_MIGRATION_URL });
  const migration = () =>
    readFileSync(
      new URL(
        "../prisma/migrations/29990104000000_koala_consultants/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
  beforeAll(async () => {
    await client.connect();
    await client.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}";
      CREATE TABLE "user" (id text PRIMARY KEY);
      CREATE TABLE spaces (id text PRIMARY KEY);
      CREATE TABLE space_members ("spaceId" text, "userId" text, role text);
      CREATE TABLE pages (id text PRIMARY KEY, "spaceId" text, "userId" text);
      CREATE FUNCTION app_rls_bypass() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;`);
    await client.query(migration());
    await client.query(migration());
    await client.query(`CREATE ROLE "${role}" NOLOGIN; GRANT USAGE ON SCHEMA "${schema}" TO "${role}"; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${role}";
      INSERT INTO "user" VALUES ('owner'), ('consultant'), ('stranger');
      INSERT INTO spaces VALUES ('company');
      INSERT INTO space_members VALUES ('company','owner','owner');
      INSERT INTO pages VALUES ('document','company','owner');
      INSERT INTO koala_consultant_accounts ("userId") VALUES ('consultant');
      INSERT INTO koala_consultant_assignments (id,"spaceId","consultantId","invitedByUserId") VALUES ('assignment','company','consultant','owner');
      INSERT INTO koala_consultant_invites (id,"tokenHash","spaceId","createdByUserId","expiresAt") VALUES ('invite','hash','company','owner',now());
      INSERT INTO koala_consultant_shares (id,"pageId","spaceId","consultantId","sharedByUserId") VALUES ('share','document','company','consultant','owner');
      INSERT INTO koala_consultant_comments (id,"shareId","authorUserId",text) VALUES ('comment','share','consultant','Plain question');
      INSERT INTO koala_consultant_reads ("shareId","userId","readAt",version) VALUES ('share','consultant',now(),1);`);
  });
  afterAll(async () => {
    await client.query(
      `RESET ROLE; DROP SCHEMA IF EXISTS "${schema}" CASCADE; DROP ROLE IF EXISTS "${role}"`,
    );
    await client.end();
  });
  const act = async (user: string) => {
    await client.query(`SET ROLE "${role}"`);
    await client.query(
      "SELECT set_config('app.user_id',$1,false),set_config('app.space_id','company',false)",
      [user],
    );
  };
  it.each(["accounts", "assignments", "invites", "shares", "comments", "reads"])(
    "hides %s from an unrelated person",
    async (table) => {
      await act("stranger");
      expect((await client.query(`SELECT * FROM koala_consultant_${table}`)).rows).toHaveLength(0);
    },
  );
  it("allows only the consultant's active conversation", async () => {
    await act("consultant");
    expect((await client.query("SELECT * FROM koala_consultant_comments")).rows).toHaveLength(1);
  });
  it("revocation hides comments at the RLS boundary", async () => {
    await client.query('RESET ROLE; UPDATE koala_consultant_shares SET "removedAt" = now()');
    await act("consultant");
    expect((await client.query("SELECT * FROM koala_consultant_comments")).rows).toHaveLength(0);
    await client.query(
      'RESET ROLE; UPDATE koala_consultant_shares SET "removedAt" = NULL; UPDATE koala_consultant_assignments SET "removedAt" = now()',
    );
    await act("consultant");
    expect((await client.query("SELECT * FROM koala_consultant_comments")).rows).toHaveLength(0);
  });
  it("does not permit tenant writes", async () => {
    await act("consultant");
    await expect(
      client.query(
        "INSERT INTO koala_consultant_comments (id,\"shareId\",\"authorUserId\",text) VALUES ('forged','share','owner','forged')",
      ),
    ).rejects.toThrow(/row-level security/);
  });
  it("cascades page and user deletion", async () => {
    await client.query("RESET ROLE; DELETE FROM pages WHERE id='document'");
    for (const table of ["shares", "comments", "reads"])
      expect((await client.query(`SELECT * FROM koala_consultant_${table}`)).rows).toHaveLength(0);
    await client.query("DELETE FROM \"user\" WHERE id='consultant'");
    expect((await client.query("SELECT * FROM koala_consultant_assignments")).rows).toHaveLength(0);
  });
});
