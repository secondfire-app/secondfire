import { randomUUID } from "node:crypto";
import { Client, escapeIdentifier } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { describeRowSecurity } from "./database/database-access.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_MIGRATION_URL);
// Tables, policies and dense rows live in a database of this suite, dropped at the end.
const isolated = enabled ? await createIsolatedKoalaDatabase() : null;
const suite = enabled ? describe : describe.skip;
suite("Koala startup coverage for future agent tables", () => {
  const owner = new Client({ connectionString: isolated?.migrationUrl });
  const runtime = createDb(isolated?.runtimeUrl as string, { encryptContent: false });
  const name = `koala_future_${randomUUID().replaceAll("-", "")}`;
  const table = escapeIdentifier(name);
  beforeAll(() => owner.connect());
  afterAll(async () => {
    await owner.query(`DROP TABLE IF EXISTS ${table}`);
    await owner.end();
    await runtime.prisma.$disconnect();
    await runtime.pool.end();
    await isolated?.drop();
  });
  it("stops the startup check when a later migration adds an uncovered agent table", async () => {
    await owner.query(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, "botId" TEXT NOT NULL)`);
    await owner.query(`INSERT INTO ${table} VALUES ('invented','invented-hidden-agent')`);
    await owner.query(`GRANT SELECT ON ${table} TO rakazo_app`);
    try {
      await expect(describeRowSecurity(runtime.prisma)).rejects.toThrow(name);
      await owner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      await owner.query(`CREATE POLICY koala_future_tenant ON ${table} FOR SELECT USING (true)`);
      await owner.query(
        `CREATE POLICY koala_access_visibility ON ${table} AS RESTRICTIVE USING ((SELECT app_rls_bypass()) OR "botId" IN (SELECT koala_visible_bots()))`,
      );
      await expect(describeRowSecurity(runtime.prisma)).resolves.toMatchObject({ enforced: true });
      const actual = await runtime.pool.query(`SELECT * FROM ${table}`);
      expect(actual.rows).toEqual([]);
    } finally {
      await owner.query(`DROP TABLE ${table}`);
    }
  });
});
