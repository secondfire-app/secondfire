import type { Client } from "pg";
import { escapeLiteral } from "pg";

// Other helpers are called by policies, application queries or invoker-rights triggers.
export const ownerOnlyFunctions = [
  "secondfire_mark_memory_pending",
  "secondfire_pilot_erase_person_in_space",
  "secondfire_pilot_member_role",
];

export async function provisionFunctionPermissions(owner: Client, runtimeRole: string) {
  // A restore without ACLs loses both the grants and the creator's defaults.
  await owner.query(`
    ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
    DO $permissions$
    DECLARE
      fn record;
      runtime constant name := ${escapeLiteral(runtimeRole)};
      is_superuser constant boolean := (SELECT rolsuper FROM pg_roles WHERE rolname = runtime);
    BEGIN
      FOR fn IN
        SELECT p.oid, p.oid::regprocedure AS signature,
          p.prorettype <> 'trigger'::regtype
            AND p.proname NOT IN (${ownerOnlyFunctions.map(escapeLiteral).join(", ")}) AS needed
        FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
          AND p.proowner = (SELECT relowner FROM pg_class WHERE oid = 'public.messages'::regclass)
          AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass
            AND d.objid = p.oid AND d.deptype = 'e')
      LOOP
        IF has_function_privilege('public', fn.oid, 'EXECUTE') THEN
          EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', fn.signature);
        END IF;
        -- Superusers always have effective EXECUTE. Provisioning reports this login separately.
        IF NOT is_superuser AND has_function_privilege(runtime, fn.oid, 'EXECUTE') <> fn.needed THEN
          EXECUTE format('%s EXECUTE ON FUNCTION %s %s %I',
            CASE WHEN fn.needed THEN 'GRANT' ELSE 'REVOKE' END, fn.signature,
            CASE WHEN fn.needed THEN 'TO' ELSE 'FROM' END, runtime);
        END IF;
        IF has_function_privilege('public', fn.oid, 'EXECUTE')
          OR (NOT is_superuser AND has_function_privilege(runtime, fn.oid, 'EXECUTE') <> fn.needed) THEN
          RAISE EXCEPTION 'Cannot set permissions for %. Check the migration role.', fn.signature;
        END IF;
      END LOOP;
    END $permissions$;
  `);
}
