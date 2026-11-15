import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";

const describePostgres =
  process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

describePostgres("Koala appearance migration", () => {
  it("assigns legacy bots by creation within each space and persists choices across reloads and deletions", async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `CREATE TEMP TABLE bots (id TEXT PRIMARY KEY, "spaceId" TEXT, "createdAt" TIMESTAMPTZ, color TEXT, "avatarSet" TEXT DEFAULT 'organic') ON COMMIT DROP`,
      );
      await client.query(`INSERT INTO bots VALUES
        ('b', 'one', '2026-01-01', '#94A3B8', 'organic'),
        ('a', 'one', '2026-01-01', '#FFFFFF', 'rakazo'),
        ('c', 'one', '2026-01-02', 'data:image/png;base64,abc', 'organic'),
        ('d', 'two', '2026-01-03', '#FFFFFF', 'organic')`);
      await client.query(
        await readFile(
          new URL(
            "../prisma/migrations/29990101000000_koala_appearance/migration.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const rows = (await client.query('SELECT id, "koalaAppearance", color FROM bots ORDER BY id'))
        .rows;
      expect(rows.map((row) => row.koalaAppearance)).toEqual([
        { ears: "classiche", nose: "classico" },
        { ears: "punta", nose: "rombo" },
        { ears: "piccole", nose: "largo" },
        { ears: "classiche", nose: "classico" },
      ]);
      expect(rows[2].color).toBe("data:image/png;base64,abc");
      await client.query(
        `UPDATE bots SET "koalaAppearance" = '{"ears":"basse","nose":"scudo"}' WHERE id = 'b'`,
      );
      await client.query(
        await readFile(
          new URL(
            "../prisma/migrations/29990101000000_koala_appearance/migration.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      await client.query(`DELETE FROM bots WHERE id = 'a'`);
      expect(
        (await client.query(`SELECT "koalaAppearance" FROM bots WHERE id = 'b'`)).rows[0]
          .koalaAppearance,
      ).toEqual({ ears: "basse", nose: "scudo" });
      expect(
        (await client.query(`SELECT "koalaAppearance" FROM bots WHERE id = 'c'`)).rows[0]
          .koalaAppearance,
      ).toEqual({ ears: "piccole", nose: "largo" });
    } finally {
      await client.query("ROLLBACK");
      client.release();
      await pool.end();
    }
  });
});
