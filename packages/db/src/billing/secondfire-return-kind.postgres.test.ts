import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { expect, it } from "vitest";
import { deployMigrations } from "../database/deferred-migrations.js";

const owner = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
const dbPackageDir = fileURLToPath(new URL("../..", import.meta.url));
const migrations = path.join(dbPackageDir, "prisma/migrations");
// The release that added the kind of a charge. The 0.44.1 line does not write it.
const KIND = "20270321000000_billing_entry_kind";

it.runIf(process.env.VERIFY_DATABASE === "1" && !!owner)(
  "keeps labelling the paid services that a release without kinds writes after a return",
  async () => {
    const database = `return_kind_${randomUUID().replaceAll("-", "")}`;
    const url = new URL(owner!);
    url.pathname = "/postgres";
    const admin = new Client({ connectionString: url.href });
    await admin.connect();
    url.pathname = `/${database}`;
    const older = mkdtempSync(path.join(tmpdir(), "return-kind-"));
    const names = readdirSync(migrations, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    const known = names.filter((name) => name < KIND);
    let sql: Client | undefined;
    try {
      await admin.query(`CREATE DATABASE "${database}"`);
      for (const name of known)
        cpSync(path.join(migrations, name), path.join(older, name), { recursive: true });
      cpSync(path.join(migrations, "migration_lock.toml"), path.join(older, "migration_lock.toml"));
      const deploy = (migrationsDir: string, previousMigrations: string[]) =>
        deployMigrations({
          migrationUrl: url.href,
          dbPackageDir,
          migrationsDir,
          previousMigrations,
        });
      await deploy(older, []);
      // Twice, as every start of the site runs the migrations again.
      await deploy(migrations, known);
      await deploy(migrations, known);
      sql = new Client({ connectionString: url.href });
      await sql.connect();
      await sql.query(`
        INSERT INTO organization(id,name,slug,"createdAt") VALUES ('org','Team','team',now());
        INSERT INTO model_credit_accounts("organizationId","updatedAt") VALUES ('org',now())`);
      const { rows } = await sql.query(`
        INSERT INTO model_credit_entries (id,"organizationId",source,"amountMicros",pending,"callId",
          provider,model,allocations,"fundedMicros","reconciliationState","createdAt")
        VALUES ('service:old','org','usage:service',-10,true,'service:old','services','example','[]',10,'pending',now()),
          ('call-old','org','usage:call',-10,true,'call-old','example','example','[]',10,'pending',now())
        RETURNING id, kind`);
      expect(rows).toEqual([
        { id: "service:old", kind: "paid_service" },
        { id: "call-old", kind: "model" },
      ]);
    } finally {
      await sql?.end();
      await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
      await admin.end();
      rmSync(older, { recursive: true, force: true });
    }
  },
  120_000,
);
