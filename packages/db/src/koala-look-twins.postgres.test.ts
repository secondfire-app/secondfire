import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { koalaConversionTwins } from "@rakazo/contracts";
import type { PoolClient } from "pg";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";

const describePostgres =
  process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;
// The test owns the transaction (everything is rolled back), so the file's own BEGIN and
// COMMIT are left out; every statement between them runs as it is.
const migration = async () =>
  (
    await readFile(
      new URL(
        "../prisma/migrations/29990119100000_koala_look_twins/migration.sql",
        import.meta.url,
      ),
      "utf8",
    )
  )
    .replace(/^BEGIN;$/m, "")
    .replace(/^COMMIT;$/m, "");
const PHOTO = "data:image/png;base64,abc";
type Row = {
  id: string;
  spaceId: string;
  createdAt: string;
  color: string;
  name: string;
  koalaAppearance: unknown;
};

/** Invented rows in temporary tables that hide the real ones for this transaction only. */
async function withAgents(
  rows: Row[],
  run: (apply: () => Promise<Row[]>, client: PoolClient) => Promise<void>,
) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `CREATE TEMP TABLE spaces (id TEXT PRIMARY KEY, "organizationId" TEXT) ON COMMIT DROP`,
    );
    await client.query(
      `CREATE TEMP TABLE bots (id TEXT PRIMARY KEY, "spaceId" TEXT, "createdAt" TIMESTAMPTZ, color TEXT, name TEXT, "koalaAppearance" JSONB) ON COMMIT DROP`,
    );
    // The real agent guard, as on the real table: it refuses the update unless switched off.
    await client.query(
      "CREATE TRIGGER koala_access_guard_bot_update BEFORE UPDATE ON pg_temp.bots FOR EACH ROW EXECUTE FUNCTION public.koala_access_guard_bot_update()",
    );
    await client.query(
      `INSERT INTO spaces VALUES ('s1', 'rossi'), ('s2', 'rossi'), ('s3', 'bianchi')`,
    );
    for (const row of rows)
      await client.query(`INSERT INTO bots VALUES ($1, $2, $3, $4, $5, $6)`, [
        row.id,
        row.spaceId,
        row.createdAt,
        row.color,
        row.name,
        row.koalaAppearance === null ? null : JSON.stringify(row.koalaAppearance),
      ]);
    const sql = await migration();
    await run(async () => {
      await client.query(sql);
      const result = await client.query(
        `SELECT id, "spaceId", to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "createdAt", color, name, "koalaAppearance" FROM bots ORDER BY id`,
      );
      return result.rows as Row[];
    }, client);
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
}
const agent = (
  id: string,
  createdAt: string,
  color: string,
  koalaAppearance: unknown,
  spaceId = "s1",
): Row => ({ id, spaceId, createdAt, color, name: `Agente ${id}`, koalaAppearance });
// JSONB keeps its own key order, so rows are compared by value, not by their text.
const changed = (before: Row[], after: Row[]) =>
  after.filter((row, index) => !isDeepStrictEqual(row, before[index]));

describePostgres("Koala twins after the conversion (migration)", () => {
  it("moves the later twin to medium fur, adding only that key", async () => {
    const rows = [
      agent("a", "2026-11-01", "#FF781C", { ears: "punta", nose: "esagono" }),
      agent("b", "2026-11-02", "#FF781C", { ears: "basse", nose: "rombo" }),
      agent("c", "2026-11-03", "#2A92FE", { ears: "basse", nose: "rombo" }),
    ];
    await withAgents(rows, async (apply) => {
      const after = await apply();
      expect(changed(rows, after)).toEqual([
        { ...rows[1]!, koalaAppearance: { ears: "basse", nose: "rombo", fur: "medio" } },
      ]);
      // The pure rule the product uses gives the same answer.
      expect(koalaConversionTwins(rows)).toEqual(["b"]);
    });
  });

  it("breaks a tie on the creation time by id", async () => {
    const rows = [
      agent("z", "2026-11-01", "#A97EFE", { ears: "grandi", nose: "scudo" }),
      agent("y", "2026-11-01", "#A97EFE", { ears: "grandi", nose: "scudo" }),
    ];
    await withAgents(rows, async (apply) => {
      const after = await apply();
      expect(after.find((row) => row.id === "y")!.koalaAppearance).toEqual(
        rows[1]!.koalaAppearance,
      );
      expect(after.find((row) => row.id === "z")!.koalaAppearance).toEqual({
        ears: "grandi",
        nose: "scudo",
        fur: "medio",
      });
    });
  });

  it.each(["#94A3B8", "#00C972", "#1CC3B0", "#64748B", "#10b981::shape_3"])(
    "leaves twins equal when the color %s is not allowed on medium fur",
    async (color) => {
      const rows = [
        agent("a", "2026-11-01", color, { ears: "punta", nose: "rombo" }),
        agent("b", "2026-11-02", color, { ears: "basse", nose: "esagono" }),
      ];
      await withAgents(rows, async (apply) => {
        expect(changed(rows, await apply())).toEqual([]);
        expect(koalaConversionTwins(rows)).toEqual([]);
      });
    },
  );

  it("of three twins leaves one light, moves one to medium and leaves the third as it is", async () => {
    const rows = [
      agent("a", "2026-11-01", "#2A92FE", { ears: "punta", nose: "rombo" }),
      agent("b", "2026-11-02", "#2A92FE", { ears: "basse", nose: "esagono" }),
      agent("c", "2026-11-03", "#2A92FE", { ears: "punta", nose: "esagono" }),
    ];
    await withAgents(rows, async (apply) => {
      const after = await apply();
      expect(after.map((row) => row.koalaAppearance)).toEqual([
        { ears: "punta", nose: "rombo" },
        { ears: "basse", nose: "esagono", fur: "medio" },
        { ears: "punta", nose: "esagono" },
      ]);
      expect(koalaConversionTwins(rows)).toEqual(["b"]);
    });
  });

  it("changes nothing when it runs a second time", async () => {
    const rows = [
      agent("a", "2026-11-01", "#2A92FE", { ears: "punta", nose: "rombo" }),
      agent("b", "2026-11-02", "#2A92FE", { ears: "basse", nose: "esagono" }),
      agent("c", "2026-11-03", "#2A92FE", { ears: "punta", nose: "esagono" }),
      agent("d", "2026-11-04", "#FF3E51", { ears: "classiche", nose: "classico" }),
      agent("e", "2026-11-05", "#FF3E51", { ears: "classiche", nose: "classico" }),
    ];
    await withAgents(rows, async (apply) => {
      const once = await apply();
      expect(changed(rows, once).map((row) => row.id)).toEqual(["b", "e"]);
      expect(changed(once, await apply())).toEqual([]);
      expect(changed(once, await apply())).toEqual([]);
    });
  });

  it("compares inside one company only, across its spaces, and never another company", async () => {
    const rows = [
      agent("a", "2026-11-01", "#2A92FE", { ears: "punta", nose: "rombo" }, "s1"),
      agent("b", "2026-11-02", "#2A92FE", { ears: "punta", nose: "rombo" }, "s3"),
      agent("c", "2026-11-03", "#2A92FE", { ears: "punta", nose: "rombo" }, "s2"),
    ];
    await withAgents(rows, async (apply) => {
      expect(changed(rows, await apply()).map((row) => row.id)).toEqual(["c"]);
    });
  });

  it("never changes a row that already has a fur, a photo, an empty or an unreadable value", async () => {
    const rows = [
      agent("a", "2026-11-01", "#2A92FE", { ears: "piegate", nose: "classico", fur: "chiaro" }),
      agent("b", "2026-11-02", "#2A92FE", { ears: "piegate", nose: "classico", fur: "chiaro" }),
      agent("c", "2026-11-03", PHOTO, { ears: "punta", nose: "rombo" }),
      agent("d", "2026-11-04", PHOTO, { ears: "punta", nose: "rombo" }),
      agent("e", "2026-11-05", "#FF781C", null),
      agent("f", "2026-11-06", "#FF781C", null),
      agent("g", "2026-11-07", "#FFAF38", { ears: "round" }),
      agent("h", "2026-11-08", "#FFAF38", { ears: "round" }),
      agent("i", "2026-11-09", "#FFAF38", "punta/rombo"),
    ];
    await withAgents(rows, async (apply) => {
      expect(changed(rows, await apply())).toEqual([]);
    });
  });

  it("does not give a second agent a medium look that is already worn", async () => {
    const rows = [
      agent("a", "2026-11-01", "#2A92FE", { ears: "piegate", nose: "classico", fur: "medio" }),
      agent("b", "2026-11-02", "#2A92FE", { ears: "punta", nose: "rombo" }),
      agent("c", "2026-11-03", "#2A92FE", { ears: "basse", nose: "esagono" }),
    ];
    await withAgents(rows, async (apply) => {
      expect(changed(rows, await apply())).toEqual([]);
    });
  });

  it("keeps the color, in its earlier value too, and counts it as the palette color", async () => {
    const rows = [
      agent("a", "2026-11-01", "#3B82F6", { ears: "punta", nose: "rombo" }),
      agent("b", "2026-11-02", "#2a92fe::shape_2", { ears: "basse", nose: "esagono" }),
    ];
    await withAgents(rows, async (apply) => {
      const after = await apply();
      expect(after.map((row) => row.color)).toEqual(["#3B82F6", "#2a92fe::shape_2"]);
      expect(after[1]!.koalaAppearance).toEqual({ ears: "basse", nose: "esagono", fur: "medio" });
    });
  });

  it("passes the agent guard only while it runs, and leaves the guard on", async () => {
    const rows = [
      agent("a", "2026-11-01", "#FF781C", { ears: "punta", nose: "esagono" }),
      agent("b", "2026-11-02", "#FF781C", { ears: "basse", nose: "rombo" }),
    ];
    await withAgents(rows, async (apply, client) => {
      expect(changed(rows, await apply()).map((row) => row.id)).toEqual(["b"]);
      const guard = await client.query(
        "SELECT tgenabled FROM pg_trigger WHERE tgrelid = 'pg_temp.bots'::regclass AND tgname = 'koala_access_guard_bot_update'",
      );
      expect(guard.rows).toEqual([{ tgenabled: "O" }]);
      await expect(client.query("UPDATE bots SET name = 'Altro' WHERE id = 'a'")).rejects.toThrow(
        "Only the owner and company administrators can manage agents",
      );
    });
  });

  it("holds on a database with no agents", async () => {
    await withAgents([], async (apply) => {
      expect(await apply()).toEqual([]);
    });
  });
});
