import { randomUUID } from "node:crypto";
import type { PoolClient } from "@rakazo/db";
import { createPool, runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requireOnlyMovableContent } from "./secondfire-movable-content.js";
import { readCatalog, resolveScope } from "./transfer-selection.js";

const ownerUrl = process.env.DATABASE_MIGRATION_URL;
const dbTests = describe.skipIf(!process.env.VERIFY_DATABASE || !ownerUrl);

dbTests("what a Space transfer cannot copy", () => {
  const pool = createPool(ownerUrl!);
  const id = randomUUID();

  const inSnapshot = <T>(work: (client: PoolClient) => Promise<T>) =>
    runAsSystem("test Space transfer", async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        return await work(client);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });

  beforeAll(async () => {
    await runAsSystem("seed", async () => {
      await pool.query(
        `INSERT INTO organization (id, name, slug, "createdAt") VALUES ($1, 'Test', $1, now())`,
        [id],
      );
      await pool.query(`INSERT INTO spaces (id, "organizationId", name) VALUES ($1, $1, 'Test')`, [
        id,
      ]);
    });
  });

  afterAll(async () => {
    await runAsSystem("clean", () => pool.query("DELETE FROM organization WHERE id = $1", [id]));
    await pool.end();
  });

  it("has a decision for every table, so a new one cannot stop or escape a transfer unseen", async () => {
    await expect(inSnapshot(readCatalog)).resolves.toBeDefined();
  });

  it("lets a Space through until it holds something, then names it", async () => {
    await inSnapshot(async (client) => {
      const scope = await resolveScope(client, [id]);
      await requireOnlyMovableContent(client, scope);
      await client.query(
        "INSERT INTO secondfire_pilot_projects (id, space_id, name) VALUES ($1::uuid, $2, 'Plan')",
        [id, id],
      );
      await client.query(
        "INSERT INTO secondfire_model_level_blocks (space_id, level) VALUES ($1, 'riservato')",
        [id],
      );
      await expect(requireOnlyMovableContent(client, scope)).rejects.toThrow(
        "cannot copy yet: shared rooms, projects and teams; who may use which model, bot or key. Nothing was exported",
      );
    });
  });
});
