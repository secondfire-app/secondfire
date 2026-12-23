-- Offline only. The rollback script uses this same inventory and DDL in reverse.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public, pg_temp;

CREATE TEMP VIEW rename_inventory AS
WITH objects(kind, id, label, parent, signature) AS (
  SELECT CASE relkind WHEN 'r' THEN 'TABLE' WHEN 'v' THEN 'VIEW' WHEN 'i' THEN 'INDEX'
           ELSE 'unexpected relation' END, oid, relname, 0::oid, ''::text
  FROM pg_class WHERE relnamespace = 'public'::regnamespace
  UNION ALL SELECT 'TYPE', oid, typname, 0, '' FROM pg_type
    WHERE typnamespace = 'public'::regnamespace AND typrelid = 0 AND typelem = 0
  UNION ALL SELECT 'FUNCTION', oid, proname, 0, oidvectortypes(proargtypes) FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
  UNION ALL SELECT 'POLICY', oid, polname, polrelid, '' FROM pg_policy
  UNION ALL SELECT 'TRIGGER', oid, tgname, tgrelid, '' FROM pg_trigger WHERE NOT tgisinternal
  UNION ALL SELECT CASE contype WHEN 'n' THEN 'NOT NULL' ELSE 'CONSTRAINT' END,
    oid, conname, conrelid, '' FROM pg_constraint WHERE connamespace = 'public'::regnamespace
  UNION ALL SELECT 'COLUMN', attrelid, attname, attrelid, '' FROM pg_attribute
    WHERE attnum > 0 AND NOT attisdropped
)
SELECT kind, id, label::text, parent, signature, coalesce(t.relname::text, '') AS relation
FROM objects LEFT JOIN pg_class t ON t.oid = parent
WHERE (parent = 0 OR t.relnamespace = 'public'::regnamespace)
  AND (label ~ '(koala|secondfire)' OR (kind = 'POLICY' AND t.relname ~ '^(koala|secondfire)_'));

DO $rename$
DECLARE
  backwards constant boolean := false;
  legacy constant text := 'koala';
  src constant text := CASE WHEN backwards THEN 'secondfire' ELSE legacy END;
  dst constant text := CASE WHEN backwards THEN legacy ELSE 'secondfire' END;
  item record;
  target text;
  definition text;
  notice_sql text;
  functions oid[];
  fn oid;
BEGIN
  -- Check names, signatures and parent relations, not just totals. Include both brands:
  -- existing Secondfire objects belong to other features and must not move on rollback.
  FOR pass IN 1..2 LOOP
    FOR item IN
      WITH expected(kind, previous, current) AS (VALUES
        ('COLUMN', '791d4b230b20472d8d8339a0fdbc8de0', '15f438bede9c20c9b5ba7dc8972e4760'),
        ('CONSTRAINT', '8f7301b248b0128ee845dab37de816cf', '986968e0a9d626b6f36ce1b0bf273549'),
        ('FUNCTION', '094a2d07849f954d90f6aee8fc800632', '89bb391e1222b099dd64021b011b5738'),
        ('INDEX', '6a441c953049a862cac4b1ac877e9d83', 'c43e8f687a67f8ff775a3a1e5ca7daa5'),
        ('NOT NULL', '140724193a72361a673ec03ebd8bf7f4', '1002142ccc28f8ff3820f6522d775ef6'),
        ('POLICY', 'c28f87bd9564ecef70eae0f7e10c64df', 'f70a2d130661b30ca5e954299a5e47a6'),
        ('TABLE', '1b5d6644bd24c4e54d2b643e3daade28', '3eccce06bb99c1b23456c17d5ceb8dd7'),
        ('TRIGGER', '9b8378f7e424267b20dba60ee9b0d9e1', '2779fef2f7889a233be3bb7cd106a0b8'),
        ('TYPE', '3a5de9e76205bf9a84e71da533ece45b', '1c64055f238fa73cb07cdb36c1439e7b'),
        ('VIEW', '3a42a269a5f92888e40f3eb204d6ca25', '12e32eaf7eba258f53dd4d2239981746')
      ), actual AS (
        SELECT kind, md5(string_agg(relation || ':' || label || ':' || signature, E'\n'
          ORDER BY relation COLLATE "C", label COLLATE "C", signature COLLATE "C")) AS digest
        FROM pg_temp.rename_inventory GROUP BY kind
      )
      SELECT * FROM expected FULL JOIN actual USING (kind)
      WHERE digest IS DISTINCT FROM CASE WHEN backwards = (pass = 1) THEN current ELSE previous END
        AND NOT (kind = 'NOT NULL' AND current_setting('server_version_num')::int < 180000)
    LOOP
      RAISE EXCEPTION 'Unexpected or missing % in public; compare rename_inventory with a clean installation before retrying (digest %)', item.kind, item.digest;
    END LOOP;
    EXIT WHEN pass = 2;

    SELECT array_agg(id) INTO functions FROM pg_temp.rename_inventory WHERE kind = 'FUNCTION';
    -- Rename children before tables. A constraint owns its supporting index (not an FK target).
    FOR item IN SELECT * FROM pg_temp.rename_inventory i
      WHERE starts_with(label, src)
        AND NOT (backwards AND ((kind = 'COLUMN' AND relation = 'runs')
          OR starts_with(label, 'secondfire_freefall_')
          OR (kind <> 'POLICY' OR starts_with(relation, 'secondfire_'))
            AND label ~ '^secondfire_pilot_(bots|confirmations|stops|runs|stop_runs|burned_starts)($|_)'))
        AND NOT (kind = 'INDEX' AND EXISTS (
          SELECT FROM pg_constraint WHERE conindid = i.id AND contype IN ('p','u','x')))
      ORDER BY kind IN ('TABLE','VIEW'), kind, label
    LOOP
      target := replace(item.label, src, dst);
      -- PostgreSQL 18 names NOT NULL constraints too. Use reversible short forms.
      IF backwards THEN
        target := replace(replace(target, '_orgmem_', '_organization_memory_'), '_erasure_receipts_org_id_', '_erasure_receipts_organization_id_');
      ELSIF octet_length(target) >= 63 THEN
        target := replace(replace(target, '_organization_memory_', '_orgmem_'), '_erasure_receipts_organization_id_', '_erasure_receipts_org_id_');
      END IF;
      IF octet_length(target) > 63 THEN RAISE EXCEPTION 'Identifier too long: %', target; END IF;
      EXECUTE CASE
        WHEN item.kind IN ('CONSTRAINT','NOT NULL','COLUMN') THEN
          format('ALTER TABLE public.%I RENAME %s %I TO %I', item.relation,
            CASE WHEN item.kind = 'COLUMN' THEN 'COLUMN' ELSE 'CONSTRAINT' END, item.label, target)
        WHEN item.kind IN ('TRIGGER','POLICY') THEN
          format('ALTER %s %I ON public.%I RENAME TO %I', item.kind, item.label, item.relation, target)
        WHEN item.kind = 'FUNCTION' THEN
          format('ALTER FUNCTION public.%I(%s) RENAME TO %I', item.label, item.signature, target)
        ELSE format('ALTER %s public.%I RENAME TO %I', item.kind, item.label, target)
      END;
    END LOOP;

    FOREACH fn IN ARRAY functions LOOP
      definition := pg_get_functiondef(fn);
      -- The durable Graphile task identifier and job key stay readable by both releases.
      definition := replace(replace(replace(replace(definition, src || '_', dst || '_'),
        src || '.memory_move', dst || '.memory_move'), src || '.provisional_space_members', dst || '.provisional_space_members'),
        src || '-memory-switch', dst || '-memory-switch');
      notice_sql := substring(definition FROM '(PERFORM pg_notify\([^;]+\.memory\.sync[^;]+;)');
      IF notice_sql IS NOT NULL THEN
        IF backwards THEN
          definition := replace(definition, notice_sql || E'\n', '');
        ELSE
          definition := replace(definition, notice_sql, replace(notice_sql, legacy, dst) || E'\n' || notice_sql);
        END IF;
      END IF;
      EXECUTE definition;
    END LOOP;
  END LOOP;
END
$rename$;
DROP VIEW pg_temp.rename_inventory;
COMMIT;
