-- Koala fork: company roles and agent access. No upstream column or policy is changed.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_company_admins (
  "spaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("spaceId", "userId"),
  FOREIGN KEY ("spaceId", "userId") REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE IF NOT EXISTS koala_access_teams (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("spaceId", id)
);
CREATE TABLE IF NOT EXISTS koala_access_team_members (
  "spaceId" TEXT NOT NULL,
  "teamId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "isLeader" BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY ("teamId", "userId"),
  FOREIGN KEY ("spaceId", "teamId") REFERENCES koala_access_teams("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId", "userId") REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE OR REPLACE FUNCTION koala_access_valid_boundaries(value JSONB) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(jsonb_typeof(value) = 'object'
    AND value->>'mode' IN ('respond','act')
    AND (value->>'computer' <> 'true' OR (value->>'email'='true' AND value->>'files'='true'))
    AND value ?& ARRAY['mode','email','files','computer','instructions','memory','activity']
    AND value - ARRAY['mode','email','files','computer','instructions','memory','activity'] = '{}'::jsonb
    AND NOT EXISTS (SELECT 1 FROM jsonb_each(value - 'mode') e WHERE jsonb_typeof(e.value) <> 'boolean'), false)
$$;
CREATE TABLE IF NOT EXISTS koala_access_boundaries (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  boundaries JSONB NOT NULL CHECK (koala_access_valid_boundaries(boundaries)),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("spaceId", id)
);
CREATE TABLE IF NOT EXISTS koala_access_grants (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "botId" TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  recipient TEXT NOT NULL CHECK (recipient IN ('everyone','team','user')),
  "teamId" TEXT,
  "userId" TEXT,
  level TEXT NOT NULL CHECK (level IN ('hidden','limited','full')),
  "boundaryId" TEXT,
  "ownBoundaries" JSONB CHECK ("ownBoundaries" IS NULL OR koala_access_valid_boundaries("ownBoundaries")),
  "decidedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "decidedByName" TEXT NOT NULL DEFAULT '',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("spaceId", "teamId") REFERENCES koala_access_teams("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId", "userId") REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  -- Referenced boundaries must be detached into per-row copies before deletion, never silently lost.
  FOREIGN KEY ("spaceId", "boundaryId") REFERENCES koala_access_boundaries("spaceId", id) ON DELETE NO ACTION ON UPDATE CASCADE,
  CHECK ((recipient = 'everyone' AND "teamId" IS NULL AND "userId" IS NULL)
    OR (recipient = 'team' AND "teamId" IS NOT NULL AND "userId" IS NULL)
    OR (recipient = 'user' AND "teamId" IS NULL AND "userId" IS NOT NULL)),
  CHECK ((level = 'limited' AND num_nonnulls("boundaryId", "ownBoundaries") = 1)
    OR (level <> 'limited' AND "boundaryId" IS NULL AND "ownBoundaries" IS NULL))
);
CREATE TABLE IF NOT EXISTS koala_access_privacy_history (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  policy TEXT NOT NULL CHECK (policy IN ('nobody','owner','owner_and_admins')),
  "changedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "changedByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE ("spaceId", id)
);
CREATE TABLE IF NOT EXISTS koala_access_notices (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "historyId" TEXT NOT NULL,
  "readAt" TIMESTAMP(3),
  FOREIGN KEY ("spaceId", "historyId") REFERENCES koala_access_privacy_history("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId", "userId") REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE IF NOT EXISTS koala_access_installation (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  "installedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- SECURITY DEFINER avoids recursive RLS. It never trusts a caller-supplied identity without
-- the existing signed system bypass; the search path cannot resolve caller-created objects.
CREATE OR REPLACE FUNCTION koala_company_role(target_space TEXT, target_user TEXT DEFAULT NULL)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE
    WHEN 'owner' = ANY(regexp_split_to_array(m.role, '\s*,\s*')) THEN 'owner'
    WHEN EXISTS (SELECT 1 FROM public.koala_company_admins a WHERE a."spaceId"=m."spaceId" AND a."userId"=m."userId") THEN 'companyAdmin'
    WHEN EXISTS (SELECT 1 FROM public.koala_access_team_members t WHERE t."spaceId"=m."spaceId" AND t."userId"=m."userId" AND t."isLeader") THEN 'teamLeader'
    ELSE 'member' END
  FROM public.space_members m
  WHERE m."spaceId"=target_space
    AND m."userId"=COALESCE(target_user, NULLIF(current_setting('app.user_id', true),''))
    AND ((SELECT public.app_rls_bypass()) OR (
      target_space=NULLIF(current_setting('app.space_id', true),'')
      AND m."userId"=NULLIF(current_setting('app.user_id', true),'')))
$$;
CREATE OR REPLACE FUNCTION koala_access_leads(target_team TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.koala_access_team_members m
    WHERE m."teamId"=target_team AND m."spaceId"=NULLIF(current_setting('app.space_id', true),'')
      AND m."userId"=NULLIF(current_setting('app.user_id', true),'') AND m."isLeader")
$$;

-- The only effective-access algorithm. The API, RLS, executor and screen all consume this
-- result: personal row > union of matching team rows > everyone. Hidden is a real override.
CREATE OR REPLACE FUNCTION koala_effective_bot_access(target_bot TEXT, target_user TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  person TEXT := COALESCE(target_user, NULLIF(current_setting('app.user_id', true),''));
  company TEXT;
  company_role TEXT;
  result JSONB;
  denied CONSTANT JSONB := '{"level":"hidden","boundaries":{"mode":"respond","email":false,"files":false,"computer":false,"instructions":false,"memory":false,"activity":false},"sources":[],"reason":"none"}';
BEGIN
  IF person IS NULL OR (NOT public.app_rls_bypass() AND person IS DISTINCT FROM NULLIF(current_setting('app.user_id', true),'')) THEN RETURN denied; END IF;
  SELECT "spaceId" INTO company FROM public.bots WHERE id=target_bot;
  IF company IS NULL THEN RETURN denied; END IF;
  company_role := public.koala_company_role(company, person);
  IF company_role IS NULL THEN RETURN denied; END IF;
  IF company_role IN ('owner','companyAdmin') THEN
    RETURN jsonb_build_object('level','full','boundaries',
      '{"mode":"act","email":true,"files":true,"computer":true,"instructions":true,"memory":true,"activity":true}'::jsonb,
      'sources','[]'::jsonb,'reason',company_role);
  END IF;
  WITH eligible AS (
    SELECT g.*, COALESCE(b.boundaries,g."ownBoundaries") AS limits,
      b.name AS "boundaryName",
      CASE g.recipient WHEN 'user' THEN 3 WHEN 'team' THEN 2 ELSE 1 END AS priority
    FROM public.koala_access_grants g
    LEFT JOIN public.koala_access_boundaries b ON b.id=g."boundaryId" AND b."spaceId"=company
    WHERE g."botId"=target_bot AND g."spaceId"=company AND (
      g.recipient='everyone' OR (g.recipient='user' AND g."userId"=person)
      OR (g.recipient='team' AND EXISTS (
        SELECT 1 FROM public.koala_access_team_members m
        WHERE m."teamId"=g."teamId" AND m."userId"=person AND m."spaceId"=company)))
  ), chosen AS (
    SELECT * FROM eligible WHERE priority=(SELECT max(priority) FROM eligible)
  ), faculties AS (
    SELECT COALESCE(bool_or(level='full'),false) AS has_full,
      COALESCE(bool_or(level='limited'),false) AS limited,
      COALESCE(bool_or(level='limited' AND limits->>'mode'='act'),false) AS act,
      COALESCE(bool_or(level='limited' AND limits->>'mode'='act' AND (limits->>'email')::boolean),false) AS email,
      COALESCE(bool_or(level='limited' AND limits->>'mode'='act' AND (limits->>'files')::boolean),false) AS files,
      COALESCE(bool_or(level='limited' AND limits->>'mode'='act' AND (limits->>'computer')::boolean AND (limits->>'email')::boolean AND (limits->>'files')::boolean),false) AS computer,
      COALESCE(bool_or(level='limited' AND (limits->>'instructions')::boolean),false) AS instructions,
      COALESCE(bool_or(level='limited' AND (limits->>'memory')::boolean),false) AS memory,
      COALESCE(bool_or(level='limited' AND (limits->>'activity')::boolean),false) AS activity,
      COALESCE(jsonb_agg(jsonb_build_object('id',id,'recipient',recipient,'teamId',"teamId",'userId',"userId",
        'level',level,'boundaryId',"boundaryId",'boundaryName',"boundaryName",
        'decidedByUserId',"decidedByUserId",'decidedByName',"decidedByName") ORDER BY id), '[]') AS sources
    FROM chosen
  ) SELECT jsonb_build_object(
    'level',CASE WHEN has_full THEN 'full' WHEN limited THEN 'limited' ELSE 'hidden' END,
    'boundaries',jsonb_build_object('mode',CASE WHEN has_full OR act THEN 'act' ELSE 'respond' END,
      'email',has_full OR email,'files',has_full OR files,'computer',has_full OR computer,
      'instructions',has_full OR instructions,'memory',has_full OR memory,'activity',has_full OR activity),
    'sources',sources,'reason','grant') INTO result FROM faculties;
  -- Hidden and missing agents produce identical responses, including metadata.
  IF result->>'level'='hidden' THEN RETURN denied; END IF;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION koala_access_grant_same_space() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.bots b WHERE b.id=NEW."botId" AND b."spaceId"=NEW."spaceId") THEN
    RAISE EXCEPTION 'koala access outside its agent space' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_access_grant_same_space ON koala_access_grants;
CREATE TRIGGER koala_access_grant_same_space BEFORE INSERT OR UPDATE OF "botId","spaceId"
  ON koala_access_grants FOR EACH ROW EXECUTE FUNCTION koala_access_grant_same_space();

-- Access changes invalidate open screens/streams after commit, including cascaded removals.
CREATE OR REPLACE FUNCTION koala_access_changed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM pg_notify('koala_access_changed',COALESCE(NEW."spaceId",OLD."spaceId"));
  RETURN NULL;
END $$;
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['koala_company_admins','koala_access_teams','koala_access_team_members','koala_access_boundaries','koala_access_grants','koala_access_privacy_history'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS koala_access_changed ON %I',t);
    EXECUTE format('CREATE TRIGGER koala_access_changed AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION koala_access_changed()',t);
  END LOOP;
END $$;

-- All fork tables are protected; system policies deliberately have USING only.
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['koala_company_admins','koala_access_teams','koala_access_team_members','koala_access_boundaries','koala_access_grants','koala_access_privacy_history','koala_access_notices','koala_access_installation'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename=t AND policyname=t||'_system') THEN
      EXECUTE format('CREATE POLICY %I ON %I USING ((SELECT app_rls_bypass()))',t||'_system',t);
    END IF;
    IF t <> 'koala_access_installation' AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename=t AND policyname=t||'_read') THEN
      EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING ("spaceId" = NULLIF(current_setting(''app.space_id'',true),'''') AND koala_company_role("spaceId") IS NOT NULL)',t||'_read',t);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['koala_access_teams','koala_access_boundaries','koala_access_grants'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename=t AND policyname=t||'_manage') THEN
      EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (koala_company_role("spaceId") IN (''owner'',''companyAdmin'')) WITH CHECK (koala_company_role("spaceId") IN (''owner'',''companyAdmin''))',t||'_manage',t);
    END IF;
  END LOOP;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND policyname='koala_company_admins_owner') THEN
    CREATE POLICY koala_company_admins_owner ON koala_company_admins FOR ALL
      USING (koala_company_role("spaceId")='owner') WITH CHECK (koala_company_role("spaceId")='owner');
    CREATE POLICY koala_access_members_add ON koala_access_team_members FOR INSERT
      WITH CHECK (koala_company_role("spaceId") IN ('owner','companyAdmin') OR (NOT "isLeader" AND koala_access_leads("teamId")));
    CREATE POLICY koala_access_members_remove ON koala_access_team_members FOR DELETE
      USING (koala_company_role("spaceId") IN ('owner','companyAdmin') OR (NOT "isLeader" AND koala_access_leads("teamId")));
    CREATE POLICY koala_access_members_update ON koala_access_team_members FOR UPDATE
      USING (koala_company_role("spaceId") IN ('owner','companyAdmin')) WITH CHECK (koala_company_role("spaceId") IN ('owner','companyAdmin'));
    CREATE POLICY koala_access_privacy_write ON koala_access_privacy_history FOR INSERT
      WITH CHECK (koala_company_role("spaceId")='owner' AND "changedByUserId"=NULLIF(current_setting('app.user_id',true),''));
    CREATE POLICY koala_access_notices_own ON koala_access_notices AS RESTRICTIVE
      USING ((SELECT app_rls_bypass()) OR "userId"=NULLIF(current_setting('app.user_id',true),''));
    CREATE POLICY koala_access_notices_read_state ON koala_access_notices FOR UPDATE
      USING ("spaceId"=NULLIF(current_setting('app.space_id',true),'') AND "userId"=NULLIF(current_setting('app.user_id',true),''));
  END IF;
END $$;

-- History is append-only even for a system writer. Only parent deletion may cascade it away.
CREATE OR REPLACE FUNCTION koala_access_privacy_immutable() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' AND NOT EXISTS (SELECT 1 FROM public.spaces WHERE id=OLD."spaceId") THEN RETURN OLD; END IF;
  IF TG_OP='UPDATE' AND NEW."changedByUserId" IS NULL
    AND to_jsonb(NEW)-'changedByUserId'=to_jsonb(OLD)-'changedByUserId'
    AND NOT EXISTS (SELECT 1 FROM public."user" WHERE id=OLD."changedByUserId") THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'koala privacy history is append-only' USING ERRCODE='23514';
END $$;
DROP TRIGGER IF EXISTS koala_access_privacy_immutable ON koala_access_privacy_history;
CREATE TRIGGER koala_access_privacy_immutable BEFORE UPDATE OR DELETE ON koala_access_privacy_history
  FOR EACH ROW EXECUTE FUNCTION koala_access_privacy_immutable();
CREATE OR REPLACE FUNCTION koala_access_privacy_stamp() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('koala-access-policy:'||NEW."spaceId"));
  SELECT greatest(clock_timestamp(),COALESCE(max("createdAt")+interval '1 millisecond',clock_timestamp()))
    INTO NEW."createdAt" FROM public.koala_access_privacy_history WHERE "spaceId"=NEW."spaceId";
  SELECT name INTO NEW."changedByName" FROM public."user" WHERE id=NEW."changedByUserId";
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_access_privacy_stamp ON koala_access_privacy_history;
CREATE TRIGGER koala_access_privacy_stamp BEFORE INSERT ON koala_access_privacy_history
  FOR EACH ROW EXECUTE FUNCTION koala_access_privacy_stamp();
CREATE OR REPLACE FUNCTION koala_access_privacy_notify() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO public.koala_access_notices (id,"spaceId","userId","historyId")
    SELECT gen_random_uuid()::text,NEW."spaceId","userId",NEW.id FROM public.space_members WHERE "spaceId"=NEW."spaceId";
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_access_privacy_notify ON koala_access_privacy_history;
CREATE TRIGGER koala_access_privacy_notify AFTER INSERT ON koala_access_privacy_history
  FOR EACH ROW EXECUTE FUNCTION koala_access_privacy_notify();
CREATE OR REPLACE FUNCTION koala_access_notice_identity() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF to_jsonb(NEW)-'readAt' IS DISTINCT FROM to_jsonb(OLD)-'readAt' THEN
    RAISE EXCEPTION 'koala notice identity is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_access_notice_identity ON koala_access_notices;
CREATE TRIGGER koala_access_notice_identity BEFORE UPDATE ON koala_access_notices
  FOR EACH ROW EXECUTE FUNCTION koala_access_notice_identity();

COMMIT;
