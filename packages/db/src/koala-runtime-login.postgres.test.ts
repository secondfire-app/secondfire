import { randomUUID } from "node:crypto";
import { Client, escapeIdentifier, escapeLiteral } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb } from "./database/client.js";
import { requireRuntimeDatabaseAccess } from "./database/database-access.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_MIGRATION_URL);
describe.skipIf(!enabled)("Koala API and worker database login", () => {
  let isolated: Awaited<ReturnType<typeof createIsolatedKoalaDatabase>>;
  let owner: Client;
  async function verify(url: string) {
    const { prisma, pool } = createDb(url, { encryptContent: false });
    try {
      return await requireRuntimeDatabaseAccess(prisma);
    } finally {
      await prisma.$disconnect();
      await pool.end();
    }
  }
  beforeAll(async () => {
    isolated = await createIsolatedKoalaDatabase();
    owner = new Client({ connectionString: isolated.migrationUrl });
    await owner.connect();
  }, 120_000);
  afterAll(async () => {
    await owner?.end();
    await isolated?.drop();
  });

  it("starts with the restricted member of rakazo_app", async () => {
    const role = decodeURIComponent(new URL(isolated.runtimeUrl).username);
    const { rows } = await owner.query("SELECT pg_has_role($1, 'rakazo_app', 'USAGE') AS member", [
      role,
    ]);
    expect(rows[0].member).toBe(true);
    await expect(verify(isolated.runtimeUrl)).resolves.toBeUndefined();
  });

  it("rejects the superuser", async () => {
    await expect(verify(isolated.migrationUrl)).rejects.toThrow(/Avvio rifiutato.*superuser/);
  });

  it("rejects a restricted login configured for migrations too", async () => {
    vi.stubEnv("DATABASE_MIGRATION_URL", isolated.runtimeUrl);
    try {
      await expect(verify(isolated.runtimeUrl)).rejects.toThrow("è il ruolo delle migrazioni");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("checks ownership of tables beyond messages", async () => {
    const role = escapeIdentifier(decodeURIComponent(new URL(isolated.runtimeUrl).username));
    await owner.query("CREATE TABLE public.login_probe (id integer)");
    try {
      await owner.query(`ALTER TABLE public.login_probe OWNER TO ${role}`);
      await expect(verify(isolated.runtimeUrl)).rejects.toThrow("possiede tabelle");
    } finally {
      await owner.query("DROP TABLE public.login_probe");
    }
  });

  it("rejects a BYPASSRLS login before reading application data", async () => {
    const url = new URL(isolated.runtimeUrl);
    url.username = `koala_probe_${randomUUID().replaceAll("-", "")}`;
    url.password = randomUUID();
    const role = escapeIdentifier(url.username);
    await owner.query(
      `CREATE ROLE ${role} LOGIN BYPASSRLS PASSWORD ${escapeLiteral(url.password)}`,
    );
    try {
      await expect(verify(url.toString())).rejects.toThrow("BYPASSRLS");
    } finally {
      await owner.query(`DROP ROLE ${role}`);
    }
  });
});
