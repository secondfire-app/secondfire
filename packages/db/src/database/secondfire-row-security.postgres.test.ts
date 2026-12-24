import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./client.js";

const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const describePostgres = process.env.VERIFY_DATABASE && migrationUrl ? describe : describe.skip;

/** The key check alone, or the key check and something more. An OR would open another way in. */
const needsTheKey = (condition: string) =>
  /^\(?(\( SELECT app_rls_bypass\(\) AS app_rls_bypass\)|app_rls_bypass\(\))( AND .*)?$/s.test(
    condition,
  ) && !/ OR /.test(condition);

/**
 * The upstream row-level security suite compares the database with the upstream lists. These are
 * the same promises for the tables, policies and functions Secondfire adds, stated as rules so a
 * new one is covered without editing a list.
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

  it("protects every Secondfire table", async () => {
    const tables = await owner.prisma.$queryRaw<Array<{ name: string; protected: boolean }>>`
      SELECT relname AS name, relrowsecurity AS protected FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
        AND relname LIKE 'secondfire\\_%'`;
    expect(tables.length).toBeGreaterThan(30);
    expect(tables.filter((table) => !table.protected)).toEqual([]);
  });

  it("opens the system policies of its tables only with the key", async () => {
    const policies = await owner.prisma.$queryRaw<
      Array<{ name: string; qual: string | null; withCheck: string | null }>
    >`
      SELECT policyname AS name, qual, with_check AS "withCheck" FROM pg_policies
      WHERE schemaname = 'public' AND tablename LIKE 'secondfire\\_%'
        AND policyname LIKE '%\\_system'`;
    expect(policies.length).toBeGreaterThan(30);
    const conditions = (policy: (typeof policies)[number]) =>
      [policy.qual, policy.withCheck].filter((condition) => condition !== null);
    expect(
      policies.filter(
        (policy) =>
          conditions(policy).length === 0 ||
          conditions(policy).some((condition) => !needsTheKey(condition)),
      ),
    ).toEqual([]);
  });

  it("only narrows what the upstream policies already let through", async () => {
    // PostgreSQL lets a row through when any permissive policy does, so a permissive policy of ours
    // beside an upstream one would widen it.
    const widened = await owner.prisma.$queryRaw<Array<{ table: string; name: string }>>`
      SELECT ours.tablename AS table, ours.policyname AS name FROM pg_policies ours
      WHERE ours.schemaname = 'public' AND ours.permissive = 'PERMISSIVE'
        AND ours.policyname ~ '^secondfire_' AND ours.tablename NOT LIKE 'secondfire\\_%'
        AND EXISTS (
          SELECT 1 FROM pg_policies theirs
          WHERE theirs.schemaname = 'public' AND theirs.tablename = ours.tablename
            AND theirs.policyname !~ '^secondfire_'
        )`;
    expect(widened).toEqual([]);
  });

  it("lets nobody call an owner-rights function without a grant", async () => {
    // A trigger function may keep PostgreSQL's default grant: it cannot be called directly.
    const open = await owner.prisma.$queryRaw<Array<{ name: string }>>`
      SELECT p.proname AS name FROM pg_proc p
      WHERE p.prosecdef AND p.pronamespace = 'public'::regnamespace
        AND p.proname LIKE 'secondfire\\_%' AND p.prorettype <> 'trigger'::regtype
        AND has_function_privilege('public', p.oid, 'EXECUTE')`;
    expect(open).toEqual([]);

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
