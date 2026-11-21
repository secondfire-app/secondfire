import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { deployMigrations } from "./database/deferred-migrations.js";
import { runAsTenant } from "./database/row-security.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";
import { listKoalaProjects } from "./koala-projects.js";

/**
 * Koala fork, progetti (21/11/2026): the practices of an installation become projects with their
 * client, untouched. The upgrade starts from the fork with the teams (29990127000000).
 */
const dbPackageDir = fileURLToPath(new URL("..", import.meta.url));
const migrations = join(dbPackageDir, "prisma/migrations");
const installed = "29990127000000_koala_agent_teams";
const projects = "29990128100000_koala_projects";

function copyInstalledHistory(destination: string) {
  mkdirSync(destination);
  cpSync(join(migrations, "migration_lock.toml"), join(destination, "migration_lock.toml"));
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name <= installed)
    .map((entry) => entry.name)
    .sort();
  for (const name of names)
    cpSync(join(migrations, name), join(destination, name), { recursive: true });
  expect(names.at(-1)).toBe(installed);
}

/** The columns a practice had before: none of them may change. */
const PRACTICE_COLUMNS = `id,"spaceId","clientId",title,status,"createdByUserId","createdAt","archivedAt","archivedByUserId"`;
async function snapshot(admin: Client) {
  const rows = async (sql: string) => (await admin.query(sql)).rows;
  return {
    clients: await rows(`SELECT * FROM koala_clients ORDER BY id`),
    practices: await rows(`SELECT ${PRACTICE_COLUMNS} FROM koala_practices ORDER BY id`),
    members: await rows(`SELECT * FROM koala_practice_members ORDER BY id`),
    work: await rows(`SELECT * FROM koala_practice_work ORDER BY id`),
  };
}

it.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "turns the practices into projects with their client, without touching a row",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "koala-projects-upgrade-"));
    const old = join(dir, "teams");
    const cleanup: (() => Promise<void>)[] = [];
    try {
      copyInstalledHistory(old);
      const upgraded = await createIsolatedKoalaDatabase(old);
      cleanup.unshift(upgraded.drop);
      const admin = new Client({ connectionString: upgraded.migrationUrl });
      await admin.connect();
      cleanup.unshift(() => admin.end());
      // Invented data of an installation: a company with two practices, one archived.
      await admin.query(`INSERT INTO "user" (id,name,email,"updatedAt") VALUES
        ('upp-owner','Titolare inventato','upp-owner@example.test',now()),
        ('upp-member','Persona inventata','upp-member@example.test',now()),
        ('upp-other','Altra persona inventata','upp-other@example.test',now())`);
      await admin.query(
        `INSERT INTO organization (id,name,slug,"createdAt") VALUES ('upp-org','Azienda inventata','upp-org',now())`,
      );
      await admin.query(
        `INSERT INTO spaces (id,"organizationId",name) VALUES ('upp-space','upp-org','Azienda inventata')`,
      );
      await admin.query(`INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES
        ('upp-m1','upp-org','upp-owner','owner',now()),('upp-m2','upp-org','upp-member','member',now()),
        ('upp-m3','upp-org','upp-other','member',now())`);
      await admin.query(`INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES
        ('upp-s1','upp-space','upp-org','upp-owner','owner',now()),('upp-s2','upp-space','upp-org','upp-member','member',now()),
        ('upp-s3','upp-space','upp-org','upp-other','member',now())`);
      await admin.query(`INSERT INTO koala_clients (id,"spaceId",name,"createdByUserId")
        VALUES ('upp-client','upp-space','Cliente inventato','upp-owner')`);
      await admin.query(`INSERT INTO koala_practices (id,"spaceId","clientId",title,"createdByUserId")
        VALUES ('upp-open','upp-space','upp-client','Bilancio inventato','upp-member')`);
      await admin.query(`INSERT INTO koala_practices (id,"spaceId","clientId",title,status,"createdByUserId","archivedAt","archivedByUserId")
        VALUES ('upp-archived','upp-space','upp-client','Pratica chiusa','archived','upp-owner',now(),'upp-owner')`);
      const before = await snapshot(admin);

      await deployMigrations({
        migrationUrl: upgraded.migrationUrl,
        migrationsDir: migrations,
        dbPackageDir,
      });
      const applied = (
        await admin.query(
          `SELECT migration_name FROM _prisma_migrations WHERE migration_name > $1 ORDER BY 1`,
          [installed],
        )
      ).rows.map((row) => row.migration_name);
      expect(applied).toContain(projects);
      expect(await snapshot(admin)).toEqual(before);
      expect(
        (
          await admin.query(
            `SELECT id, stage, "dueDate", "doneAt", "deletedAt", "memoryFolder" FROM koala_practices ORDER BY id`,
          )
        ).rows,
      ).toEqual([
        {
          id: "upp-archived",
          stage: "in_progress",
          dueDate: null,
          doneAt: null,
          deletedAt: null,
          memoryFolder: null,
        },
        {
          id: "upp-open",
          stage: "in_progress",
          dueDate: null,
          doneAt: null,
          deletedAt: null,
          memoryFolder: null,
        },
      ]);
      // A new project without a client defaults to «Da fare».
      expect(
        (
          await admin.query(`INSERT INTO koala_practices (id,"spaceId",title)
            VALUES ('upp-new','upp-space','Sito web') RETURNING stage, "clientId"`)
        ).rows[0],
      ).toEqual({ stage: "todo", clientId: null });
      await admin.query(`DELETE FROM koala_practices WHERE id = 'upp-new'`);

      // The same people see it as before, now as a project with its client.
      const runtime = createDb(upgraded.runtimeUrl, { encryptContent: false });
      cleanup.unshift(() => runtime.pool.end());
      const as = (userId: string) => ({ spaceId: "upp-space", userId });
      const seen = async (userId: string) =>
        runAsTenant(as(userId), () => listKoalaProjects(runtime.prisma, as(userId)));
      expect((await seen("upp-member")).map((project) => project)).toEqual([
        expect.objectContaining({
          id: "upp-open",
          title: "Bilancio inventato",
          clientName: "Cliente inventato",
          stage: "in_progress",
          memoryFolder: "progetti/bilancio-inventato",
        }),
      ]);
      expect((await seen("upp-owner")).map((project) => project.id)).toEqual(["upp-open"]);
      expect(await seen("upp-other")).toEqual([]);
      expect(
        (
          await runAsTenant(as("upp-owner"), () =>
            listKoalaProjects(runtime.prisma, as("upp-owner"), { archived: true }),
          )
        ).map((project) => project.id),
      ).toEqual(["upp-archived"]);
    } finally {
      for (const step of cleanup) await step().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  300_000,
);
