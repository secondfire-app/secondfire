import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { EncryptedSecretStore } from "@secondfire/adapters";
import { createPool, LocalKeyProvider, masterKeysFromEnv, runAsSystem } from "@secondfire/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { deleteSource } from "./transfer-delete.js";
import { exportSpaces } from "./transfer-export.js";
import { DestinationSeals, SealTranslator } from "./transfer-keys.js";

const ownerUrl = process.env.DATABASE_MIGRATION_URL;
const dbTests = describe.skipIf(!process.env.VERIFY_DATABASE || !ownerUrl);

dbTests("what a Space transfer cannot copy", () => {
  const pool = createPool(ownerUrl!);
  const secrets = new EncryptedSecretStore(process.env.ENCRYPTION_KEY!);
  const made: string[] = [];
  let id: string;

  const run = (sql: string, values: unknown[] = []) =>
    runAsSystem("test Space transfer", () => pool.query(sql, values));
  const count = async (table: string, column: string) =>
    (await run(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [id])).rowCount;

  /** What the export wrote, its receipt, or why it stopped. */
  async function exported() {
    let written = "";
    const { signal } = new AbortController();
    const result = await runAsSystem("test export", () =>
      exportSpaces({
        pool,
        spaceIds: [id],
        seals: new SealTranslator(
          {
            secrets,
            spaceKeys: new LocalKeyProvider(masterKeysFromEnv()),
          },
          new DestinationSeals({ encryptionKey: `destination-${id}`, masterKeys: "" }),
          signal,
        ),
        storage: undefined,
        dataDir: "/nonexistent",
        out: new Writable({
          write(chunk, _encoding, done) {
            written += chunk;
            done();
          },
        }),
        signal,
      }),
    ).then(
      ({ receipt }) => ({ receipt, error: "" }),
      (error: Error) => ({ receipt: "", error: error.message }),
    );
    return { ...result, written };
  }
  const removed = (receipt: string) =>
    runAsSystem("test deletion", () =>
      deleteSource({
        pool,
        spaceIds: [id],
        receipt,
        confirm: true,
        storage: undefined,
        dataDir: "/nonexistent",
        log: () => undefined,
      }),
    );

  beforeEach(async () => {
    id = randomUUID();
    made.push(id);
    await run(
      `INSERT INTO organization (id, name, slug, "createdAt") VALUES ($1, 'Test', $1, now())`,
      [id],
    );
    await run(
      `INSERT INTO spaces (id, "organizationId", name, "pausedAt") VALUES ($1, $1, 'Test', now() - interval '1 day')`,
      [id],
    );
  });
  afterAll(async () => {
    await run("DELETE FROM organization WHERE id = ANY($1)", [made]);
    await run('DELETE FROM "user" WHERE id = ANY($1)', [made]);
    await pool.end();
  });

  const addSecret = async () => {
    const context = {
      operationId: "test",
      traceId: "test",
      spaceId: id,
      userId: "",
      signal: new AbortController().signal,
    };
    const { ref } = await secrets.put("a key", context, { recordId: id });
    await run(
      `INSERT INTO secrets (id, "organizationId", kind, ciphertext) VALUES ($1, $1, 'memory', $2)`,
      [id, ref],
    );
  };
  const content: Record<string, () => Promise<unknown>> = {
    "shared rooms, projects and teams": () =>
      run(
        "INSERT INTO secondfire_pilot_projects (id, space_id, name) VALUES ($1::uuid, $2, 'Plan')",
        [id, id],
      ),
    "who may use which model, bot or key": () =>
      run("INSERT INTO secondfire_model_level_blocks (space_id, level) VALUES ($1, 'riservato')", [
        id,
      ]),
    "archived copies of the organization memory": async () => {
      await addSecret();
      await run(
        `INSERT INTO secondfire_organization_memory_archives (id, organization_id, kind, secret_id, sha256, ciphertext)
         VALUES ($1::uuid, $2, 'return', $2, repeat('a', 64), 'sealed')`,
        [id, id],
      );
    },
    "receipts of erased personal data": () =>
      run(
        `INSERT INTO secondfire_pilot_erasure_receipts (organization_id, space_id, deleted_personal, anonymized_shared)
         VALUES ($1, $1, 1, 0)`,
        [id],
      ),
  };

  it.each(Object.keys(content))(
    "stops the export before it writes, and the deletion, for %s",
    async (label) => {
      await content[label]!();

      const { written, error } = await exported();
      expect(error).toContain(`cannot copy yet: ${label}. Nothing was exported`);
      expect(written).toBe("");
      await expect(removed("any receipt")).rejects.toThrow(`${label}. Nothing was deleted`);
    },
  );

  it("keeps a receipt about a Space deleted earlier", async () => {
    await run(
      `INSERT INTO secondfire_pilot_erasure_receipts (organization_id, space_name, deleted_personal, anonymized_shared)
       VALUES ($1, 'Gone', 1, 0)`,
      [id],
    );
    expect((await exported()).error).toContain("receipts of erased personal data");
  });

  it("says which keys of outside programs must be made again", async () => {
    for (const sql of [
      `INSERT INTO "user" (id, name, email, "updatedAt") VALUES ($1, 'Person', $1 || '@example.test', now())`,
      `INSERT INTO member (id, "organizationId", "userId", role, "createdAt") VALUES ($1, $1, $1, 'owner', now())`,
      `INSERT INTO space_members (id, "spaceId", "organizationId", "userId", role, "createdAt")
       VALUES ($1, $1, $1, $1, 'owner', now())`,
      `INSERT INTO bots (id, "spaceId", "userId", name, color, "updatedAt") VALUES ($1, $1, $1, 'Bot', 'blue', now())`,
      `INSERT INTO secondfire_program_keys (id, space_id, user_id, bot_id, digest, access)
       VALUES ($1::uuid, $1::text, $1::text, $1::text, $1::text, 'read')`,
    ])
      await run(sql, [id]);
    const { written } = await exported();
    expect(written).toContain("secondfire_program_keys: 1 (these keys work only on this install");
  });

  it("closes an organization that once used an outside memory and disconnected it", async () => {
    await addSecret();
    await run(
      `INSERT INTO secondfire_organization_memory_connections (organization_id, provider, base_url, tenant_id, secret_id, status)
       VALUES ($1, 'arkbrain', 'https://memory.example.test', $2::uuid, $1, 'off')`,
      [id, id],
    );
    await run(
      `INSERT INTO secondfire_organization_memory_links (organization_id, space_id, kind) VALUES ($1, $1, 'space')`,
      [id],
    );
    const { receipt, error } = await exported();
    expect(error).toBe("");

    await expect(removed(receipt)).resolves.toMatchObject({ deleted: true });
    expect(await count("organization", "id")).toBe(0);
    expect(await count("secondfire_organization_memory_links", "organization_id")).toBe(0);
  });
});
