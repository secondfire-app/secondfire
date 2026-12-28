import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { pollUntil } from "@secondfire/core";
import {
  asSystem,
  beginPilotKeyChange,
  createDb,
  LocalKeyProvider,
  masterKeysFromEnv,
  pilotKeysStay,
} from "@secondfire/db";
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
  "leaves no kept sign-in of Pilot under a key that changed, and Pilot closed until the change is finished",
  async () => {
    // The command works on every space, so it gets a database of its own.
    const name = `${template}_kept_${randomUUID().replaceAll("-", "")}`;
    const at = (database: string) => {
      const url = new URL(ownerUrl!);
      url.pathname = `/${database}`;
      return url.href;
    };
    const admin = createDb(at("postgres")).pool;
    await admin.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
    const { prisma, pool } = createDb(at(name));
    const system = asSystem(prisma);
    const stays = () => system.$transaction(pilotKeysStay);
    try {
      const env = { ENCRYPTION_KEY: "test-encryption-key-test-encryption-key" };
      let said = "";
      let child: ReturnType<typeof execFile> | undefined;
      const run = (...words: string[]) =>
        new Promise<number>((done) => {
          child = execFile(
            process.execPath,
            ["--import", "tsx", cli, ...words],
            {
              env: {
                PATH: process.env.PATH,
                DATABASE_URL: at(name),
                ...env,
              },
            },
            (error, out, wrong) => {
              said = out + wrong;
              done(error ? 1 : 0);
            },
          );
        });
      /** Once a statement on this table waits for whoever holds it. */
      const waits = (table: string) =>
        pollUntil(
          async () =>
            (
              await pool.query(
                `SELECT 1 FROM pg_locks WHERE relation = '${table}'::regclass AND NOT granted`,
              )
            ).rowCount || undefined,
          { intervalMs: 50, timeoutMs: 60_000, onTimeout: () => undefined },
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
        expect([await left(...words.split(" ")), await stays()], words).toEqual([[0, 0], true]);

      // One change of the keys is going on: another one is refused, and neither changes nor removes anything.
      const first = await beginPilotKeyChange(system, pool, "rotate", () => undefined);
      expect(await left("rotate")).toEqual([1, 2]);
      expect(said).toContain("another command is changing the keys");
      expect(await stays()).toBe(false);
      expect(first.leave()).toContain('Run "rotate" again');
      expect(await stays()).toBe(false);
      expect([await left("rotate"), await stays()]).toEqual([[0, 0], true]);

      // One is killed halfway. Pilot stays closed, and whoever makes the change again finds nothing in the way.
      const holds = await pool.connect();
      try {
        await holds.query("BEGIN; LOCK TABLE space_keys IN ACCESS EXCLUSIVE MODE");
        await pool.query(keep);
        const over = run("rotate");
        await waits("space_keys");
        expect([await stays(), await rows()]).toEqual([false, 0]);
        child?.kill("SIGKILL");
        expect(await over).toBe(1);
        await holds.query("COMMIT");
      } finally {
        holds.release();
      }
      expect(await run("status")).toBe(0);
      expect(said).toContain('Pilot starts no job: "rotate" was not finished');
      // Another command does its own work, and leaves that one unfinished.
      expect([await left("migrate"), await stays()]).toEqual([[0, 0], false]);
      expect([await left("rotate"), await stays()]).toEqual([[0, 0], true]);
      expect(await run("status")).toBe(0);
      expect(said).not.toContain("Pilot");

      // One item that does not open: the command does the others, whose keys did change, and ends badly.
      await pool.query(`SET LOCAL session_replication_role = replica;
        INSERT INTO vault_credentials (id, "userId", name, origin, auth, ciphertext, "updatedAt")
        VALUES ('odd', 'u', 'odd', 'https://shop.example', '{}', 'v1:odd', now())`);
      expect([await left("migrate"), await stays()]).toEqual([[1, 0], false]);
      expect(said).toContain('Run "migrate" again, or "decrypt"');
      await pool.query("DELETE FROM vault_credentials");
      expect([await left("decrypt"), await stays()]).toEqual([[0, 0], true]);

      // The key of one Space changes, and the command ends at that of the next one.
      const wrap = (spaceId: string) =>
        new LocalKeyProvider(masterKeysFromEnv(env)).wrap(randomBytes(32), { spaceId, version: 1 });
      await pool.query("DELETE FROM space_keys");
      for (const [id, space] of [
        ["a", "a"],
        // It is that of another Space.
        ["b", "c"],
      ] as const) {
        const { masterKeyId, wrappedKey } = await wrap(space);
        await pool.query(
          `INSERT INTO space_keys (id, "spaceId", version, "masterKeyId", "wrappedKey") VALUES ($1, $1, 1, $2, $3)`,
          [id, masterKeyId, wrappedKey],
        );
      }
      // One job was given what is kept, and one was not.
      await pool.query(`SET LOCAL session_replication_role = replica;
        INSERT INTO pilot_work (run_id, effect_id, space_id, user_id, bot_id, computer_id, boot,
          activation, sites, expires_at, handed)
        SELECT job, job, 's', 'u', 'b', 'c', 'boot', 'a', '{https://shop.example}', now() + interval '1 minute', handed
        FROM (VALUES ('given', 'yes'), ('not', NULL)) AS work (job, handed)`);
      Object.assign(env, { ENCRYPTION_MASTER_KEYS: `next:${randomBytes(32).toString("hex")}` });
      // It broke off, and what was kept went before the first key changed.
      expect(await left("rotate")).toEqual([1, 0]);
      const { rows: keys } = await pool.query(
        `SELECT "masterKeyId" = 'next' AS changed FROM space_keys ORDER BY id`,
      );
      expect(keys).toEqual([{ changed: true }, { changed: false }]);
      expect(await stays()).toBe(false);
      const { rows: jobs } = await pool.query("SELECT handed FROM pilot_work ORDER BY effect_id");
      expect(jobs).toEqual([{ handed: "left" }, { handed: null }]);
      await pool.query("DELETE FROM space_keys WHERE id = 'b'");
      expect([await left("rotate"), await stays()]).toEqual([[0, 0], true]);
      // Before their tables are there, the command works as it always did.
      for (const table of ["pilot_key_change", "pilot_person_sign_ins", "pilot_sign_ins"]) {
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
