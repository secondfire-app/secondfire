// Run only against the disposable PostgreSQL cluster used by the integration suite.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  createPool,
  deployMigrations,
  ownerOnlyFunctions,
  provisionRuntimeRole,
  RUNTIME_ROLE,
} from "@secondfire/db";
import { stageSecondfireMigrations } from "@secondfire/secondfire/stage-migrations";

const server = new URL(process.env.CI_POSTGRES_URL!);
const admin = createPool(server.href);
const container = process.env.CI_POSTGRES_CONTAINER;
const dbPackageDir = path.resolve("packages/db");
const staged = stageSecondfireMigrations(dbPackageDir);

function postgres(command: string, database: string, args: string[], input?: Buffer) {
  const options = { input, maxBuffer: 64 * 1024 * 1024 };
  const flags = ["-U", server.username, "-d", database, ...args];
  if (container)
    return execFileSync("docker", ["exec", "-i", container, command, ...flags], options);
  return execFileSync(command, ["-h", server.hostname, "-p", server.port || "5432", ...flags], {
    ...options,
    env: { ...process.env, PGPASSWORD: decodeURIComponent(server.password) },
  });
}

async function checkGrants(url: string) {
  const owner = createPool(url);
  try {
    await owner.query(
      "CREATE FUNCTION public.grant_probe() RETURNS int LANGUAGE sql AS 'SELECT 1'",
    );
    const { rows } = await owner.query<{
      proname: string;
      trigger: boolean;
      shared: boolean;
      allowed: boolean;
    }>(
      `
      SELECT p.proname, p.prorettype = 'trigger'::regtype AS trigger,
        has_function_privilege('public', p.oid, 'EXECUTE') AS shared,
        has_function_privilege($1::name, p.oid, 'EXECUTE') AS allowed
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
        AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass
          AND d.objid = p.oid AND d.deptype = 'e')`,
      [RUNTIME_ROLE],
    );
    assert.deepEqual(
      rows.filter((fn) => fn.shared || (fn.trigger && fn.allowed)),
      [],
    );
    assert.deepEqual(
      rows
        .filter((fn) => !fn.trigger && !fn.allowed)
        .map((fn) => fn.proname)
        .sort(),
      [...ownerOnlyFunctions, "grant_probe"].sort(),
    );
    await owner.query("DROP FUNCTION public.grant_probe()");
  } finally {
    await owner.end();
  }
}

const databases: string[] = [];
try {
  let backup: Buffer | undefined;
  for (const clean of [true, false]) {
    const name = `restore_${randomUUID().replaceAll("-", "")}`;
    await admin.query(`CREATE DATABASE "${name}"`);
    databases.push(name);
    const migrationUrl = new URL(`/${name}`, server).href;
    if (clean) {
      await deployMigrations({ migrationUrl, dbPackageDir, migrationsDir: staged?.migrationsDir });
      // Provisioning repairs missing grants. Check what migrations alone produced first.
      await checkGrants(migrationUrl);
      backup = postgres("pg_dump", name, ["--format=custom", "--no-owner", "--no-privileges"]);
    }
    postgres(
      "pg_restore",
      name,
      ["--exit-on-error", "--no-owner", ...(clean ? ["--clean", "--if-exists"] : [])],
      backup,
    );
    const runtime = new URL(migrationUrl);
    runtime.username = name;
    runtime.password = randomUUID();
    assert.deepEqual(await provisionRuntimeRole(migrationUrl, runtime.href), {});
    await checkGrants(migrationUrl);
    const app = createPool(runtime.href);
    try {
      await app.query("SELECT count(*) FROM messages");
    } finally {
      await app.end();
    }
  }
} finally {
  staged?.cleanup();
  for (const name of databases) {
    await admin.query(`DROP DATABASE "${name}"`);
    await admin.query(`DROP ROLE IF EXISTS "${name}"`);
  }
  await admin.end();
}
