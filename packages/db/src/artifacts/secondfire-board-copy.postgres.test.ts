import { readdirSync, readFileSync } from "node:fs";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { LocalKeyProvider } from "../encryption/content-keys.js";
import { migrateBoardsToCollections } from "./migrate-boards-to-collections.js";

const owner = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
const drop = "20270316010000_drop_legacy_boards";

describe.skipIf(!owner || !process.env.VERIFY_DATABASE)("legacy board receipts", () => {
  const name = `boards_${process.pid}_${Date.now()}`;
  let admin: Client;
  let sql: Client;
  let db: ReturnType<typeof createDb>;
  let removal: string;
  const copy = () => runAsSystem("copy boards", () => migrateBoardsToCollections(db.prisma));

  beforeEach(async () => {
    const url = new URL(owner!);
    url.pathname = "/postgres";
    admin = new Client({ connectionString: url.href });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${name}"`);
    url.pathname = `/${name}`;
    sql = new Client({ connectionString: url.href });
    await sql.connect();
    // Use the real schema immediately before the drop, isolated from other suites.
    const files = new Map<string, URL>();
    for (const root of ["../../prisma/migrations/", "../../../secondfire/migrations/"]) {
      const dir = new URL(root, import.meta.url);
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) files.set(entry.name, new URL(`${entry.name}/migration.sql`, dir));
      }
    }
    await sql.query(
      "CREATE TABLE _prisma_migrations(migration_name text, rolled_back_at timestamptz, finished_at timestamptz)",
    );
    for (const id of [...files.keys()].sort()) {
      if (id >= drop) break;
      await sql.query(readFileSync(files.get(id)!, "utf8"));
      await sql.query("INSERT INTO _prisma_migrations VALUES ($1,null,now())", [id]);
    }
    removal = readFileSync(files.get(drop)!, "utf8");
    db = createDb(url.href, {
      encryptContent: true,
      keyProvider: new LocalKeyProvider([{ id: "fixture", key: Buffer.alloc(32, 2) }]),
    });
    await sql.query(`
      INSERT INTO "user"(id,name,email,"createdAt","updatedAt") VALUES ('person','Reader','reader@example.test',now(),now());
      INSERT INTO organization(id,name,slug,"createdAt") VALUES ('org','Team','team',now());
      INSERT INTO spaces(id,name,"organizationId") VALUES ('space','Office','org');
      INSERT INTO bots(id,"spaceId","userId",name,color,"updatedAt") VALUES ('bot','space','person','Helper','blue',now());
      INSERT INTO boards(id,"spaceId","ticketPrefix","updatedAt") VALUES ('board','space','DOC',now());
      INSERT INTO tickets(id,"spaceId","boardId",number,title,"createdByUserId","assigneeBotId","updatedAt")
        VALUES ('first','space','board',1,'Private title','person','bot',now());
      INSERT INTO ticket_comments(id,"spaceId","ticketId",body,"authorBotId","updatedAt")
        VALUES ('comment','space','first','Private note','bot',now());
    `);
    expect((await copy()).ticketsMigrated).toBe(1);
  });

  afterEach(async () => {
    await db?.prisma.$disconnect();
    await db?.pool.end();
    await sql?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.end();
  });

  it("reports only affected IDs and keeps both versions after a comment changes", async () => {
    await sql.query(`UPDATE collection_records SET "archivedAt"=now();
      UPDATE ticket_comments SET body='Edited note'`);
    await expect(sql.query(removal)).rejects.toThrow(
      /uncopied or changed tickets: first\. Restart/,
    );
    expect((await copy()).ticketsMigrated).toBe(1);
    expect((await copy()).ticketsMigrated).toBe(0);
    const records = await runAsSystem("check copies", () =>
      db.prisma.collectionRecord.findMany({
        orderBy: { archivedAt: { sort: "asc", nulls: "last" } },
      }),
    );
    expect(records).toMatchObject([
      {
        archivedAt: expect.any(Date),
        values: { comments: expect.stringContaining("Private note") },
      },
      { archivedAt: null, values: { comments: expect.stringContaining("Edited note") } },
    ]);
  });

  it("copies only new tickets after a return and allows deletion after the bot and creator leave", async () => {
    await sql.query(`UPDATE boards SET "nextNumber"=3, "updatedAt"=now();
      INSERT INTO tickets(id,"spaceId","boardId",number,title,"updatedAt")
        VALUES ('second','space','board',2,'Added later',now())`);
    expect((await copy()).ticketsMigrated).toBe(1);
    await sql.query(`DELETE FROM bots WHERE id='bot'; DELETE FROM "user" WHERE id='person'`);
    await sql.query(removal);
    expect(
      (
        await sql.query(
          `SELECT to_regclass('boards') AS original, count(DISTINCT "recordId")::int AS copies FROM collection_record_keys`,
        )
      ).rows,
    ).toEqual([{ original: null, copies: 2 }]);
  });
});
