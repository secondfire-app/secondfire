-- Koala fork: oversight starts at the later of policy widening and role acquisition.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_chats_role_periods (
  "spaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','companyAdmin')),
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT (clock_timestamp() AT TIME ZONE 'UTC'),
  PRIMARY KEY ("spaceId","userId",role),
  FOREIGN KEY ("spaceId","userId") REFERENCES space_members("spaceId","userId") ON DELETE CASCADE ON UPDATE CASCADE
);
ALTER TABLE koala_chats_role_periods ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_chats_system ON koala_chats_role_periods;
CREATE POLICY koala_chats_system ON koala_chats_role_periods USING ((SELECT app_rls_bypass()));

CREATE OR REPLACE FUNCTION koala_chats_role_period() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET timezone='UTC' AS $$
DECLARE target_space TEXT; target_user TEXT; target_role TEXT; has_role BOOLEAN;
BEGIN
  target_space:=CASE WHEN TG_OP='DELETE' THEN OLD."spaceId" ELSE NEW."spaceId" END;
  target_user:=CASE WHEN TG_OP='DELETE' THEN OLD."userId" ELSE NEW."userId" END;
  target_role:=CASE WHEN TG_TABLE_NAME='space_members' THEN 'owner' ELSE 'companyAdmin' END;
  IF TG_OP='DELETE' THEN has_role:=false;
  ELSIF TG_TABLE_NAME='space_members' THEN has_role:='owner'=ANY(regexp_split_to_array(NEW.role,'\s*,\s*'));
  ELSE has_role:=true;
  END IF;
  IF has_role THEN
    INSERT INTO public.koala_chats_role_periods ("spaceId","userId",role)
    VALUES (target_space,target_user,target_role) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.koala_chats_role_periods WHERE "spaceId"=target_space AND "userId"=target_user AND role=target_role;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_chats_role_period ON space_members;
CREATE TRIGGER koala_chats_role_period AFTER INSERT OR UPDATE OF role OR DELETE ON space_members
  FOR EACH ROW EXECUTE FUNCTION koala_chats_role_period();
DROP TRIGGER IF EXISTS koala_chats_role_period ON koala_company_admins;
CREATE TRIGGER koala_chats_role_period AFTER INSERT OR DELETE ON koala_company_admins
  FOR EACH ROW EXECUTE FUNCTION koala_chats_role_period();
REVOKE ALL ON FUNCTION koala_chats_role_period() FROM PUBLIC;

-- Earlier installations did not record owner transfers. Do not infer a historical permission
-- from membership age: existing roles start at installation of this safeguard, exactly once.
INSERT INTO koala_chats_role_periods ("spaceId","userId",role)
SELECT "spaceId","userId",'owner' FROM space_members WHERE 'owner'=ANY(regexp_split_to_array(role,'\s*,\s*'))
UNION ALL SELECT "spaceId","userId",'companyAdmin' FROM koala_company_admins
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION koala_chats_privacy_since(target_space TEXT,target_user TEXT DEFAULT NULL)
RETURNS TIMESTAMP LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp SET timezone='UTC' AS $$
  WITH role AS (SELECT public.koala_company_role(target_space,target_user) AS value),
  history AS MATERIALIZED (
    SELECT h."createdAt",h.id,CASE WHEN r.value='owner' THEN h.policy IN ('owner','owner_and_admins')
      WHEN r.value='companyAdmin' THEN h.policy='owner_and_admins' ELSE false END AS allowed
    FROM public.koala_access_privacy_history h CROSS JOIN role r WHERE h."spaceId"=target_space
  ), last_denial AS (SELECT max("createdAt") AS at FROM history WHERE NOT allowed),
  policy AS (
    SELECT min(h."createdAt") AS at FROM history h CROSS JOIN last_denial d
    WHERE h.allowed AND (d.at IS NULL OR h."createdAt">d.at)
      AND COALESCE((SELECT allowed FROM history ORDER BY "createdAt" DESC,id DESC LIMIT 1),false)
  )
  SELECT greatest(p.at,r."grantedAt") FROM policy p JOIN public.koala_chats_role_periods r
    ON r."spaceId"=target_space AND r."userId"=COALESCE(target_user,NULLIF(current_setting('app.user_id',true),''))
      AND r.role=(SELECT value FROM role)
  WHERE p.at IS NOT NULL
$$;

-- Prisma timestamps are UTC wall clocks. SQL defaults and trigger assignments must use
-- the same representation even when the session or database chooses another timezone.
DO $$ DECLARE entry RECORD;
BEGIN
  FOR entry IN SELECT c.relname,a.attname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE n.nspname='public' AND c.relname LIKE 'koala_%' AND a.atttypid='timestamp'::regtype
      AND pg_get_expr(d.adbin,d.adrelid) ~* '(now\(|clock_timestamp|CURRENT_TIMESTAMP)'
  LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I SET DEFAULT (clock_timestamp() AT TIME ZONE ''UTC'')',entry.relname,entry.attname);
  END LOOP;
  FOR entry IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname LIKE 'koala_%'
  LOOP EXECUTE format('ALTER FUNCTION %s SET timezone=''UTC''',entry.signature); END LOOP;
END $$;
COMMIT;
