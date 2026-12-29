import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./client.js";
import { RUNTIME_ROLE } from "./database-access.js";

const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const describePostgres = process.env.VERIFY_DATABASE && migrationUrl ? describe : describe.skip;

/** One line, with the check of the system's key as one word. */
const plain = (condition: string) =>
  condition
    .replaceAll("( SELECT app_rls_bypass() AS app_rls_bypass)", "app_rls_bypass")
    .replaceAll("app_rls_bypass()", "app_rls_bypass")
    .replace(/\s+/g, " ");

/** The key check alone, or the key check and something more. An OR would open another way in. */
function needsTheKey(condition: string) {
  let outer = plain(condition).replace(/^\((.*)\)$/, "$1");
  for (let nested = ""; nested !== outer; ) {
    nested = outer;
    outer = nested.replace(/\([^()]*\)/g, "");
  }
  return /^app_rls_bypass( AND |$)/.test(outer) && !/ OR /.test(outer);
}

/**
 * Asks who is acting: through one of our functions, the actor's own settings, or a row of another
 * table, which has policies of its own.
 */
const asksWhoActs = (condition: string) =>
  /\bsecondfire_\w+\(|current_setting\('app\.(space|user)_id'|EXISTS \( SELECT/.test(condition) &&
  !/\btrue\b/.test(condition.replace(/current_setting\([^)]*\)/g, ""));

/** One policy may let both the system and a person in. Each is read by hand, so a new one fails. */
const KEY_OR_PERSON: Readonly<Record<string, RegExp>> = {
  // The attempts of a run are for whoever sees the run.
  "attempts.secondfire_pilot_attempts":
    /^\(app_rls_bypass OR \(EXISTS \( SELECT 1 FROM runs WHERE \(runs\.id = attempts\."runId"\)\)\)\)$/,
  // Receipts of erased data are for who manages the Space or, once it is gone, its organization.
  "secondfire_pilot_erasure_receipts.secondfire_erasure_receipts_read":
    /^\(app_rls_bypass OR \(\(space_id IS NOT NULL\) AND secondfire_pilot_manages\(space_id\)\) OR \(\(space_id IS NULL\) AND \(organization_id IS NOT NULL\) AND \(EXISTS \( SELECT 1 FROM \(spaces s JOIN member m ON .* AND secondfire_pilot_manages\(s\.id\) AND \(m\."userId" = secondfire_pilot_actor_user\(\)\) AND .*\)\)\)\)$/,
};
/**
 * The upstream row-level security suite compares the database with the upstream lists. These are
 * the same promises for the tables, policies and functions Secondfire adds, stated as rules so a
 * new one is covered without editing a list. The `pilot_` tables are ours without our prefix: the
 * migration of `pilot_work` says why.
 */
describePostgres("Secondfire row-level security (PostgreSQL)", () => {
  let owner: ReturnType<typeof createDb>;

  beforeAll(() => {
    owner = createDb(migrationUrl!);
  });
  afterAll(async () => {
    await owner?.prisma.$disconnect();
    await owner?.pool.end();
  });

  it("protects every Secondfire table, and every table a policy of ours is written for", async () => {
    const tables = await owner.prisma.$queryRaw<Array<{ name: string; protected: boolean }>>`
      SELECT relname AS name, relrowsecurity AS protected FROM pg_class c
      WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
        AND (relname LIKE 'secondfire\\_%' OR relname LIKE 'pilot\\_%' OR EXISTS (
          SELECT 1 FROM pg_policy WHERE polrelid = c.oid AND polname ~ '^(secondfire|johnny)_'))`;
    expect(tables.length).toBeGreaterThan(30);
    expect(tables.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        "attempts",
        "pilot_work",
        "pilot_history",
        "pilot_logins",
        "pilot_sign_ins",
        "pilot_person_sign_ins",
        "pilot_key_change",
      ]),
    );
    expect(tables.filter((table) => !table.protected)).toEqual([]);
  });

  it("lets a row through only for the system's key or for whoever is acting", async () => {
    // Exactly the policies the upstream suite leaves out. A restrictive one can only take away.
    const policies = await owner.prisma.$queryRaw<
      Array<{ name: string; qual: string | null; withCheck: string | null }>
    >`
      SELECT tablename || '.' || policyname AS name, qual, with_check AS "withCheck"
      FROM pg_policies
      WHERE schemaname = 'public' AND permissive = 'PERMISSIVE'
        AND (tablename LIKE 'pilot\\_%' OR tablename LIKE 'secondfire\\_%'
          OR policyname LIKE 'secondfire\\_%')`;
    expect(policies.length).toBeGreaterThan(100);
    const opens = ({ name, qual, withCheck }: (typeof policies)[number]) => {
      const conditions = [qual, withCheck].filter((condition) => condition !== null);
      return (
        !conditions.length ||
        conditions.some((condition) => {
          if (!/rls_/.test(condition)) return name.endsWith("_system") || !asksWhoActs(condition);
          return !needsTheKey(condition) && !KEY_OR_PERSON[name]?.test(plain(condition));
        })
      );
    };
    expect(policies.filter(opens)).toEqual([]);
  });

  it("only narrows what the upstream policies already let through", async () => {
    // PostgreSQL lets a row through when any permissive policy does, so a permissive policy of ours
    // on an upstream table could widen it. Our attempts policy above requires a visible run
    // or the system key. Check that the run itself still requires the same Space or key.
    const added = await owner.prisma.$queryRaw<Array<{ name: string }>>`
      SELECT tablename || '.' || policyname AS name FROM pg_policies
      WHERE schemaname = 'public' AND permissive = 'PERMISSIVE'
        AND policyname ~ '^(secondfire|johnny)_' AND tablename NOT LIKE 'secondfire\\_%'`;
    expect(added).toEqual([{ name: "attempts.secondfire_pilot_attempts" }]);
    const beside = await owner.prisma.$queryRaw<Array<{ name: string; qual: string }>>`
      SELECT policyname AS name, qual FROM pg_policies
      WHERE schemaname = 'public' AND tablename IN ('attempts', 'runs')
        AND permissive = 'PERMISSIVE' ORDER BY policyname`;
    expect(beside.map(({ name }) => name)).toEqual([
      "attempts_system",
      "attempts_tenant",
      "runs_system",
      "runs_tenant",
      "secondfire_pilot_attempts",
    ]);
    const rules = Object.fromEntries(beside.map(({ name, qual }) => [name, plain(qual)]));
    expect(rules.runs_system).toBe("app_rls_bypass");
    expect(rules.runs_tenant).toBe(
      `("spaceId" = NULLIF(current_setting('app.space_id'::text, true), ''::text))`,
    );
  });

  it("ends what Pilot kept of a login in every Space, when its person changes it in one", async () => {
    const client = await owner.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`
        INSERT INTO "user" (id, name, email, "updatedAt") VALUES ('u', 'u', 'u@example.test', now());
        SET LOCAL session_replication_role = replica;
        INSERT INTO vault_credentials (id, "userId", name, origin, auth, ciphertext, "updatedAt")
          VALUES ('c', 'u', 'n', 'https://a.example', '{}', 'x', now());
        INSERT INTO vault_credential_bots (id, "credentialId", "botId", "userId", "spaceId")
          VALUES ('l1', 'c', 'b1', 'u', 's1'), ('l2', 'c', 'b2', 'u', 's2');
        INSERT INTO pilot_sign_ins (link_id, space_id, bot_id, user_id, saved_at, activation, job)
          VALUES ('l1', 's1', 'b1', 'u', now(), 'a', 'j'), ('l2', 's2', 'b2', 'u', now(), 'a', 'j');
        SET LOCAL session_replication_role = origin;
        SET LOCAL ROLE rakazo_app;
        SET LOCAL app.user_id = 'u';
        SET LOCAL app.space_id = 's1';
        SET LOCAL app.vault_access_version = '2';
        UPDATE vault_credentials SET title = 't', "updatedAt" = now() + interval '1 second'`);
      const { rows } = await client.query(
        "SELECT current_setting('app.space_id') AS space, current_setting('app.user_id') AS person",
      );
      expect(rows).toEqual([{ space: "s1", person: "u" }]);
      await client.query("RESET ROLE");
      expect((await client.query("SELECT 1 FROM pilot_sign_ins")).rowCount).toBe(0);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("removes the sign-ins of the version before also where the owner of the tables is no superuser", async () => {
    const migration = await readFile(
      new URL(
        "../../prisma/migrations/20270319120000_pilot_sign_in_order/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const client = await owner.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`
        DROP TRIGGER pilot_end_sign_ins ON vault_credentials;
        DROP TRIGGER pilot_new_yes ON pilot_logins;
        DROP FUNCTION pilot_end_sign_ins();
        ALTER TABLE pilot_sign_ins DROP COLUMN yes_id, DROP COLUMN grant_id, DROP COLUMN turn;
        ALTER TABLE pilot_logins DROP COLUMN grant_id;
        ALTER TABLE pilot_work DROP COLUMN turn, DROP COLUMN handed;
        SET LOCAL session_replication_role = replica;
        INSERT INTO pilot_sign_ins (link_id, space_id, bot_id, user_id, saved_at, activation, job)
          VALUES ('l1', 's1', 'b1', 'u', now(), 'a', 'j'), ('l2', 's2', 'b2', 'u', now(), 'a', 'j');
        SET LOCAL session_replication_role = origin;
        CREATE ROLE pilot_plain_owner NOSUPERUSER NOBYPASSRLS;
        GRANT USAGE, CREATE ON SCHEMA public TO pilot_plain_owner;
        ALTER TABLE vault_credentials OWNER TO pilot_plain_owner;
        ALTER TABLE vault_credential_bots OWNER TO pilot_plain_owner;
        ALTER TABLE pilot_sign_ins OWNER TO pilot_plain_owner;
        ALTER TABLE pilot_logins OWNER TO pilot_plain_owner;
        ALTER TABLE pilot_work OWNER TO pilot_plain_owner;
        SET LOCAL ROLE pilot_plain_owner`);
      await client.query(migration.replace(/^(BEGIN|COMMIT);$/gm, ""));
      await client.query("RESET ROLE");
      expect((await client.query("SELECT 1 FROM pilot_sign_ins")).rowCount).toBe(0);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("gives what the version before wrote the names both versions read, also where the owner is no superuser", async () => {
    const migration = await readFile(
      new URL(
        "../../prisma/migrations/20270324000000_pilot_one_name_for_a_yes/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const client = await owner.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`
        DROP TRIGGER pilot_new_yes ON pilot_logins;
        DROP FUNCTION pilot_new_yes();
        -- What these rows belong to is not here.
        ALTER TABLE pilot_logins DROP CONSTRAINT pilot_logins_space_id_fkey,
          DROP CONSTRAINT pilot_logins_user_id_fkey, DROP CONSTRAINT pilot_logins_bot_id_fkey,
          DROP CONSTRAINT pilot_logins_credential_id_fkey;
        ALTER TABLE pilot_sign_ins DROP CONSTRAINT pilot_sign_ins_link_id_fkey,
          DROP CONSTRAINT pilot_sign_ins_space_id_bot_id_fkey;
        ALTER TABLE pilot_history DROP CONSTRAINT pilot_history_thread_id_fkey,
          DROP CONSTRAINT pilot_history_run_id_fkey;
        SET LOCAL session_replication_role = replica;
        INSERT INTO pilot_logins (id, grant_id, space_id, user_id, bot_id, credential_id, saved_at, site, activation)
          VALUES ('row', 'yes', 's1', 'u', 'b1', 'c', now(), 'https://a.example', 'a');
        INSERT INTO pilot_sign_ins (link_id, space_id, bot_id, user_id, saved_at, activation, job, yes_id, grant_id)
          VALUES ('l1', 's1', 'b1', 'u', now(), 'a', 'j', 'row', 'yes');
        INSERT INTO pilot_history (id, space_id, thread_id, run_id, user_id, bot_id, site, action, result, consent,
            confirmed_by, confirmed_at)
          VALUES ('h', 's1', 't', 'r', 'u', 'b1', 'https://a.example', 'always', 'done', 'job', 'u', now());
        SET LOCAL session_replication_role = origin;
        CREATE ROLE pilot_plain_owner NOSUPERUSER NOBYPASSRLS;
        GRANT USAGE, CREATE ON SCHEMA public TO pilot_plain_owner;
        GRANT EXECUTE ON FUNCTION app_rls_bypass() TO pilot_plain_owner;
        ALTER TABLE pilot_sign_ins OWNER TO pilot_plain_owner;
        ALTER TABLE pilot_logins OWNER TO pilot_plain_owner;
        ALTER TABLE pilot_history OWNER TO pilot_plain_owner;
        SET LOCAL ROLE pilot_plain_owner`);
      await client.query(migration.replace(/^(BEGIN|COMMIT);$/gm, ""));
      await client.query("RESET ROLE");
      const read = async (text: string) => (await client.query(text)).rows;
      expect(await read("SELECT id FROM pilot_logins")).toEqual([{ id: "yes" }]);
      expect(await read("SELECT yes_id FROM pilot_sign_ins")).toEqual([{ yes_id: "yes" }]);
      expect(await read("SELECT action, result, control FROM pilot_history")).toEqual([
        { action: "login", result: "skipped", control: "yes ended" },
      ]);
      const forced = await read(
        "SELECT relname FROM pg_class WHERE relname ~ '^pilot_(logins|history)$' AND relforcerowsecurity",
      );
      expect(forced).toHaveLength(2);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("requires explicit execution grants for project functions", async () => {
    // The restore suite probes future grants as the migration owner, who can differ from the test login.
    const [result] = await owner.prisma.$queryRaw<Array<{ grants: number }>>`
      SELECT count(*)::int AS grants FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace
        AND p.proowner = (SELECT relowner FROM pg_class WHERE oid = 'public.messages'::regclass)
        AND (has_function_privilege('public', p.oid, 'EXECUTE')
          OR (p.prorettype = 'trigger'::regtype
            AND has_function_privilege(${RUNTIME_ROLE}::name, p.oid, 'EXECUTE')))
        AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass
          AND d.objid = p.oid AND d.deptype = 'e')`;
    expect(result?.grants).toBe(0);
  });

  it("keeps the temporary schema last for owner-rights functions", async () => {
    const searchPaths = await owner.prisma.$queryRaw<
      Array<{ name: string; config: string[] | null }>
    >`
      SELECT p.proname AS name, p.proconfig AS config FROM pg_proc p
      WHERE p.prosecdef AND p.pronamespace = 'public'::regnamespace
        AND p.proname LIKE 'secondfire\\_%'`;
    expect(searchPaths.length).toBeGreaterThan(20);
    expect(
      searchPaths.filter(
        (fn) => !fn.config?.some((setting) => /^search_path=.*\bpg_temp$/.test(setting)),
      ),
    ).toEqual([]);
  });
});
