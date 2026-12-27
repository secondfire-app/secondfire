import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createDb } from "@rakazo/db";
import { expect, it } from "vitest";

const cli = fileURLToPath(new URL("./content-encryption.ts", import.meta.url));
// Making a database needs the owner login.
const databaseUrl = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
const databaseTest = process.env.VERIFY_DATABASE && databaseUrl ? it : it.skip;

/** The command works on every space, so it gets a database where only the kept sign-ins are. */
databaseTest(
  "leaves no kept sign-in of Pilot under a key that changes",
  async () => {
    const name = `kept_${randomUUID().replaceAll("-", "")}`;
    const own = new URL(databaseUrl!);
    own.pathname = `/${name}`;
    const shared = createDb(databaseUrl!);
    await shared.pool.query(`CREATE DATABASE ${name}`);
    const { pool } = createDb(own.href);
    try {
      const tables = ["pilot_sign_ins", "pilot_person_sign_ins"];
      for (const table of tables) await pool.query(`CREATE TABLE ${table} (kept text)`);
      const left = async (...words: string[]) => {
        for (const table of tables) await pool.query(`INSERT INTO ${table} VALUES ('one')`);
        await new Promise((done) =>
          execFile(process.execPath, ["--import", "tsx", cli, ...words], {
            env: { PATH: process.env.PATH, DATABASE_URL: own.href },
          }).once("close", done),
        );
        const kept = tables.map((table) => `SELECT kept FROM ${table}`).join(" UNION ALL ");
        return (await pool.query(kept)).rowCount;
      };
      expect(await left("rotate", "--dry-run")).toBe(2);
      for (const words of [["rotate"], ["rotate", "--reencrypt"], ["migrate"], ["decrypt"]])
        expect(await left(...words), words.join(" ")).toBe(0);
    } finally {
      await pool.end();
      await shared.pool.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await shared.pool.end();
    }
  },
  120_000,
);
