import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { pollUntil } from "@rakazo/core";
import { createPool } from "@rakazo/db";
import { expect, it } from "vitest";

const cli = fileURLToPath(new URL("./content-encryption.ts", import.meta.url));
// Making a database needs the owner login. This file already runs in a copy of one that has every table.
const ownerUrl = process.env.VERIFY_DATABASE
  ? (process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL)
  : undefined;
const mine = ownerUrl && new URL(ownerUrl).pathname.slice(1);
const template = mine?.replace(/_[0-9a-f]{32}$/, "");
const databaseTest = template && template !== mine ? it : it.skip;

databaseTest(
  "leaves no kept sign-in of Pilot under a key that changed, and takes none away before it did",
  async () => {
    // The command works on every space, so it gets a database of its own.
    const name = `${template}_kept_${randomUUID().replaceAll("-", "")}`;
    const at = (database: string) => {
      const url = new URL(ownerUrl!);
      url.pathname = `/${database}`;
      return url.href;
    };
    const admin = createPool(at("postgres"));
    await admin.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
    const pool = createPool(at(name));
    try {
      const run = (...words: string[]) =>
        new Promise<number>((done) =>
          execFile(
            process.execPath,
            ["--import", "tsx", cli, ...words],
            {
              env: {
                PATH: process.env.PATH,
                DATABASE_URL: at(name),
                ENCRYPTION_KEY: "test-encryption-key-test-encryption-key",
              },
            },
            (error) => done(error ? 1 : 0),
          ),
        );
      const keep = `SET LOCAL session_replication_role = replica;
        INSERT INTO pilot_sign_ins (link_id, space_id, bot_id, user_id, saved_at, activation, job)
        VALUES ('one', 's', 'b', 'u', now(), 'a', 'j') ON CONFLICT DO NOTHING;
        INSERT INTO pilot_person_sign_ins (space_id, user_id, bot_id, site, activation, job, turn)
        VALUES ('s', 'u', 'b', 'https://shop.example', 'a', 'j', 0) ON CONFLICT DO NOTHING`;
      const rows = async () =>
        (
          await pool.query(
            "SELECT 1 FROM pilot_sign_ins UNION ALL SELECT 1 FROM pilot_person_sign_ins",
          )
        ).rowCount;
      const left = async (...words: string[]) => {
        await pool.query(keep);
        const code = await run(...words);
        return [code, await rows()];
      };
      expect(await left("rotate", "--dry-run")).toEqual([0, 2]);
      for (const words of ["rotate", "rotate --reencrypt", "migrate", "decrypt"])
        expect(await left(...words.split(" ")), words).toEqual([0, 0]);

      // A job that is writing one when the keys change.
      const job = await pool.connect();
      try {
        await job.query("BEGIN");
        await job.query(keep);
        const over = run("rotate");
        const waits = async () => {
          const { rowCount } = await pool.query(
            "SELECT 1 FROM pg_locks WHERE relation = 'pilot_sign_ins'::regclass AND NOT granted",
          );
          return rowCount || undefined;
        };
        await Promise.race([
          over,
          pollUntil(waits, { intervalMs: 50, timeoutMs: 60_000, onTimeout: () => undefined }),
        ]);
        await job.query("COMMIT");
        expect(await over).toBe(0);
      } finally {
        job.release();
      }
      expect(await rows()).toBe(0);

      // One item that does not open: the command does the others, whose keys did change, and ends badly.
      await pool.query(`SET LOCAL session_replication_role = replica;
        INSERT INTO vault_credentials (id, "userId", name, origin, auth, ciphertext, "updatedAt")
        VALUES ('odd', 'u', 'odd', 'https://shop.example', '{}', 'v1:odd', now())`);
      expect(await left("migrate")).toEqual([1, 0]);
      await pool.query("DELETE FROM vault_credentials");

      await pool.query("ALTER TABLE space_keys RENAME TO away");
      expect(await left("rotate")).toEqual([1, 2]);
      await pool.query("ALTER TABLE away RENAME TO space_keys");
      // Before their tables are there, the command works as it always did.
      for (const table of ["pilot_person_sign_ins", "pilot_sign_ins"]) {
        await pool.query(`DROP TABLE ${table}`);
        expect(await run("rotate"), table).toBe(0);
      }
    } finally {
      await pool.end();
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await admin.end();
    }
  },
  180_000,
);
