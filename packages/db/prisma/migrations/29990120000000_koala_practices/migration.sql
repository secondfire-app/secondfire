-- Koala fork, memoria fase 2, blocco A: clients and practices (pratiche) inside a company.
-- Additive: new tables, functions and policies only. No upstream row or policy is changed.
-- A practice belongs to one client of one company (space). The people of the company assigned
-- to it see it, as do the owner and the company administrators; a guest or a consultant sees it
-- only once invited to that practice. Background work sees only the practices it was given
-- (app.koala_work_practices, set by the worker as `scope:<ids>`).
BEGIN;

CREATE TABLE IF NOT EXISTS koala_clients (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- Sealed with the company key when content encryption is on.
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 4000),
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" TIMESTAMP(3),
  UNIQUE ("spaceId", id)
);

CREATE TABLE IF NOT EXISTS koala_practices (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "clientId" TEXT NOT NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 4000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'archived')),
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" TIMESTAMP(3),
  "archivedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  UNIQUE ("spaceId", id),
  FOREIGN KEY ("spaceId", "clientId") REFERENCES koala_clients("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ((status = 'archived') = ("archivedAt" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS koala_practices_space_client_idx ON koala_practices("spaceId", "clientId");

CREATE TABLE IF NOT EXISTS koala_practice_members (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- member: a person of the company; guest and consultant: invited from outside.
  role TEXT NOT NULL CHECK (role IN ('member', 'guest', 'consultant')),
  "addedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "removedAt" TIMESTAMP(3),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS koala_practice_members_active_key
  ON koala_practice_members("practiceId", "userId") WHERE "removedAt" IS NULL;
CREATE INDEX IF NOT EXISTS koala_practice_members_user_idx
  ON koala_practice_members("userId", "practiceId") WHERE "removedAt" IS NULL;

-- The chats and routines whose work a practice is given to. Helpers inherit from the run
-- that delegated them. A run with no binding sees no practice.
CREATE TABLE IF NOT EXISTS koala_practice_work (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  "threadId" TEXT REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "routineId" TEXT REFERENCES routines(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "removedAt" TIMESTAMP(3),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (num_nonnulls("threadId", "routineId") = 1)
);
CREATE INDEX IF NOT EXISTS koala_practice_work_thread_idx ON koala_practice_work("threadId") WHERE "removedAt" IS NULL;
CREATE INDEX IF NOT EXISTS koala_practice_work_routine_idx ON koala_practice_work("routineId") WHERE "removedAt" IS NULL;

-- A person's own request carries no work scope. Background work always does.
CREATE OR REPLACE FUNCTION koala_practice_person_request() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
    AND COALESCE(current_setting('app.koala_work_practices', true), '') = ''
$$;

-- A full person of the company: a member of the space who is not a guest there.
CREATE OR REPLACE FUNCTION koala_practice_insider(target_space TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.space_members s JOIN public.member m
      ON m."organizationId" = s."organizationId" AND m."userId" = s."userId"
    WHERE s."spaceId" = target_space
      AND target_space = NULLIF(current_setting('app.space_id', true), '')
      AND s."userId" = NULLIF(current_setting('app.user_id', true), '')
      AND 'guest' <> ALL(regexp_split_to_array(s.role, '\s*,\s*'))
      AND 'guest' <> ALL(regexp_split_to_array(m.role, '\s*,\s*')))
$$;

-- Owner or company administrator, never a guest.
CREATE OR REPLACE FUNCTION koala_practice_space_manager(target_space TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_practice_insider(target_space)
    AND COALESCE(public.koala_company_role(target_space) IN ('owner', 'companyAdmin'), false)
$$;

-- Every check of a practice goes through this one set: the barrier, the API and the worker.
CREATE OR REPLACE FUNCTION koala_visible_practices() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT p.id FROM public.koala_practices p
  WHERE p."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
    AND (COALESCE(current_setting('app.koala_work_practices', true), '') = ''
      OR p.id = ANY(string_to_array(
        substr(current_setting('app.koala_work_practices', true), length('scope:') + 1), ',')))
    AND (public.koala_practice_space_manager(p."spaceId") OR EXISTS (
      SELECT 1 FROM public.koala_practice_members pm
      WHERE pm."practiceId" = p.id AND pm."spaceId" = p."spaceId" AND pm."removedAt" IS NULL
        AND pm."userId" = NULLIF(current_setting('app.user_id', true), '')
        AND CASE pm.role
          WHEN 'consultant' THEN EXISTS (SELECT 1 FROM public.koala_consultant_assignments a
            WHERE a."spaceId" = p."spaceId" AND a."consultantId" = pm."userId" AND a."removedAt" IS NULL)
          WHEN 'guest' THEN EXISTS (SELECT 1 FROM public.space_members s
            WHERE s."spaceId" = p."spaceId" AND s."userId" = pm."userId")
          ELSE public.koala_practice_insider(p."spaceId") END))
$$;

CREATE OR REPLACE FUNCTION koala_visible_clients() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.id FROM public.koala_clients c
  WHERE c."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    AND ((public.koala_practice_person_request() AND (public.koala_practice_space_manager(c."spaceId")
        OR (c."createdByUserId" = NULLIF(current_setting('app.user_id', true), '')
          AND public.koala_practice_insider(c."spaceId"))))
      OR EXISTS (SELECT 1 FROM public.koala_practices p
        WHERE p."clientId" = c.id AND p."spaceId" = c."spaceId"
          AND p.id IN (SELECT public.koala_visible_practices())))
$$;

-- Assign, invite and archive: the owner and administrators, or a company person on the practice.
CREATE OR REPLACE FUNCTION koala_practice_can_manage(target_practice TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_practice_person_request() AND EXISTS (
    SELECT 1 FROM public.koala_practices p
    WHERE p.id = target_practice AND p.id IN (SELECT public.koala_visible_practices())
      AND (public.koala_practice_space_manager(p."spaceId") OR EXISTS (
        SELECT 1 FROM public.koala_practice_members pm
        WHERE pm."practiceId" = p.id AND pm."removedAt" IS NULL AND pm.role = 'member'
          AND pm."userId" = NULLIF(current_setting('app.user_id', true), '')
          AND public.koala_practice_insider(p."spaceId"))))
$$;

-- Whoever is added must really be what the row says, whoever adds them.
CREATE OR REPLACE FUNCTION koala_practice_member_identity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.role = 'consultant' THEN
    IF NOT EXISTS (SELECT 1 FROM public.koala_consultant_assignments a
        WHERE a."spaceId" = NEW."spaceId" AND a."consultantId" = NEW."userId" AND a."removedAt" IS NULL) THEN
      RAISE EXCEPTION 'koala practice: % is not a consultant of this company', NEW."userId" USING ERRCODE = '23514';
    END IF;
  ELSIF NOT EXISTS (
      SELECT 1 FROM public.space_members s JOIN public.member m
        ON m."organizationId" = s."organizationId" AND m."userId" = s."userId"
      WHERE s."spaceId" = NEW."spaceId" AND s."userId" = NEW."userId"
        AND ((NEW.role = 'guest') = ('guest' = ANY(regexp_split_to_array(s.role, '\s*,\s*'))
          OR 'guest' = ANY(regexp_split_to_array(m.role, '\s*,\s*'))))) THEN
    RAISE EXCEPTION 'koala practice: % is not a % of this company', NEW."userId", NEW.role USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_practice_member_identity ON koala_practice_members;
CREATE TRIGGER koala_practice_member_identity BEFORE INSERT OR UPDATE OF role, "userId", "spaceId", "removedAt"
  ON koala_practice_members FOR EACH ROW WHEN (NEW."removedAt" IS NULL)
  EXECUTE FUNCTION koala_practice_member_identity();

-- Clients and practices never move between companies; a practice never changes client.
CREATE OR REPLACE FUNCTION koala_practice_fixed_owner() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."spaceId" IS DISTINCT FROM OLD."spaceId" OR NEW.id IS DISTINCT FROM OLD.id
    OR to_jsonb(NEW)->'clientId' IS DISTINCT FROM to_jsonb(OLD)->'clientId'
    OR to_jsonb(NEW)->'practiceId' IS DISTINCT FROM to_jsonb(OLD)->'practiceId'
    OR to_jsonb(NEW)->'userId' IS DISTINCT FROM to_jsonb(OLD)->'userId' THEN
    RAISE EXCEPTION 'koala practice: owner columns are fixed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_practice_fixed_owner ON koala_practices;
CREATE TRIGGER koala_practice_fixed_owner BEFORE UPDATE ON koala_practices
  FOR EACH ROW EXECUTE FUNCTION koala_practice_fixed_owner();
DROP TRIGGER IF EXISTS koala_practice_fixed_owner ON koala_clients;
CREATE TRIGGER koala_practice_fixed_owner BEFORE UPDATE ON koala_clients
  FOR EACH ROW EXECUTE FUNCTION koala_practice_fixed_owner();
DROP TRIGGER IF EXISTS koala_practice_fixed_owner ON koala_practice_members;
CREATE TRIGGER koala_practice_fixed_owner BEFORE UPDATE ON koala_practice_members
  FOR EACH ROW EXECUTE FUNCTION koala_practice_fixed_owner();
DROP TRIGGER IF EXISTS koala_practice_fixed_owner ON koala_practice_work;
CREATE TRIGGER koala_practice_fixed_owner BEFORE UPDATE ON koala_practice_work
  FOR EACH ROW EXECUTE FUNCTION koala_practice_fixed_owner();

-- Whoever opens a practice is assigned to it, so a company person keeps seeing what they opened.
CREATE OR REPLACE FUNCTION koala_practice_assign_creator() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."createdByUserId" IS NOT NULL THEN
    INSERT INTO public.koala_practice_members (id, "spaceId", "practiceId", "userId", role, "addedByUserId")
    VALUES (gen_random_uuid()::text, NEW."spaceId", NEW.id, NEW."createdByUserId", 'member', NEW."createdByUserId")
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_practice_assign_creator ON koala_practices;
CREATE TRIGGER koala_practice_assign_creator AFTER INSERT ON koala_practices
  FOR EACH ROW EXECUTE FUNCTION koala_practice_assign_creator();

ALTER TABLE koala_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_practices ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_practice_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_practice_work ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_practice_system ON koala_clients;
CREATE POLICY koala_practice_system ON koala_clients USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_read ON koala_clients;
CREATE POLICY koala_practice_read ON koala_clients FOR SELECT USING (id IN (SELECT koala_visible_clients()));
DROP POLICY IF EXISTS koala_practice_insert ON koala_clients;
CREATE POLICY koala_practice_insert ON koala_clients FOR INSERT WITH CHECK (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND (SELECT koala_practice_person_request()) AND koala_practice_insider("spaceId")
  AND "createdByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_practice_update ON koala_clients;
CREATE POLICY koala_practice_update ON koala_clients FOR UPDATE
  USING (id IN (SELECT koala_visible_clients()) AND (SELECT koala_practice_person_request()) AND koala_practice_space_manager("spaceId"))
  WITH CHECK ((SELECT koala_practice_person_request()) AND koala_practice_space_manager("spaceId"));

DROP POLICY IF EXISTS koala_practice_system ON koala_practices;
CREATE POLICY koala_practice_system ON koala_practices USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_read ON koala_practices;
CREATE POLICY koala_practice_read ON koala_practices FOR SELECT USING (id IN (SELECT koala_visible_practices()));
DROP POLICY IF EXISTS koala_practice_insert ON koala_practices;
CREATE POLICY koala_practice_insert ON koala_practices FOR INSERT WITH CHECK (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND (SELECT koala_practice_person_request()) AND koala_practice_insider("spaceId")
  AND "createdByUserId" = NULLIF(current_setting('app.user_id', true), '')
  AND "clientId" IN (SELECT koala_visible_clients()));
DROP POLICY IF EXISTS koala_practice_update ON koala_practices;
CREATE POLICY koala_practice_update ON koala_practices FOR UPDATE
  USING (koala_practice_can_manage(id)) WITH CHECK (koala_practice_can_manage(id));

DROP POLICY IF EXISTS koala_practice_system ON koala_practice_members;
CREATE POLICY koala_practice_system ON koala_practice_members USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_read ON koala_practice_members;
CREATE POLICY koala_practice_read ON koala_practice_members FOR SELECT
  USING ("practiceId" IN (SELECT koala_visible_practices()));
DROP POLICY IF EXISTS koala_practice_insert ON koala_practice_members;
CREATE POLICY koala_practice_insert ON koala_practice_members FOR INSERT WITH CHECK (
  koala_practice_can_manage("practiceId") AND "addedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_practice_update ON koala_practice_members;
CREATE POLICY koala_practice_update ON koala_practice_members FOR UPDATE
  USING (koala_practice_can_manage("practiceId")) WITH CHECK (koala_practice_can_manage("practiceId"));

DROP POLICY IF EXISTS koala_practice_system ON koala_practice_work;
CREATE POLICY koala_practice_system ON koala_practice_work USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_read ON koala_practice_work;
CREATE POLICY koala_practice_read ON koala_practice_work FOR SELECT
  USING ("practiceId" IN (SELECT koala_visible_practices()));
DROP POLICY IF EXISTS koala_practice_insert ON koala_practice_work;
CREATE POLICY koala_practice_insert ON koala_practice_work FOR INSERT WITH CHECK (
  koala_practice_can_manage("practiceId") AND "createdByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_practice_update ON koala_practice_work;
CREATE POLICY koala_practice_update ON koala_practice_work FOR UPDATE
  USING (koala_practice_can_manage("practiceId")) WITH CHECK (koala_practice_can_manage("practiceId"));

-- koala_practice_work names a chat: the access and chat barriers apply to it like to any other.
SELECT public.koala_refresh_barriers(ARRAY['koala_practice_work']);

REVOKE ALL ON FUNCTION koala_practice_person_request() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_insider(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_space_manager(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_visible_practices() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_visible_clients() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_can_manage(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_member_identity() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_assign_creator() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_practice_person_request() TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_practice_insider(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_practice_space_manager(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_visible_practices() TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_visible_clients() TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_practice_can_manage(TEXT) TO rakazo_app;
COMMIT;
