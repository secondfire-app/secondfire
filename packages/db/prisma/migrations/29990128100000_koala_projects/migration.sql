-- Koala fork, progetti (21/11/2026), approved by the owner: a practice (pratica) becomes a
-- project, the work place of one goal such as «Sito web». Same tables, same visibility: a person
-- sees a project only when assigned to it, or as the owner or a company administrator; guests and
-- consultants only once invited. A project has a name, an optional client, a stage (todo,
-- in_progress, done), a due date, people, agents and teams, its chats (koala_practice_work), its
-- files (koala_sources) and a memory folder.
--
-- Existing rows: none is rewritten. The client becomes optional (a NOT NULL relaxed). The new
-- column stage reads 'in_progress' on existing practices through its fill value (no row update,
-- no trigger fired); new projects default to 'todo'. Forward-only: dropping the new columns would
-- lose stages, due dates and deletions, and a project without client would break the old NOT NULL.
BEGIN;

ALTER TABLE koala_practices ALTER COLUMN "clientId" DROP NOT NULL;
ALTER TABLE koala_practices ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'in_progress';
ALTER TABLE koala_practices ALTER COLUMN stage SET DEFAULT 'todo';
ALTER TABLE koala_practices DROP CONSTRAINT IF EXISTS koala_practices_stage_check;
ALTER TABLE koala_practices ADD CONSTRAINT koala_practices_stage_check
  CHECK (stage IN ('todo', 'in_progress', 'done'));
ALTER TABLE koala_practices ADD COLUMN IF NOT EXISTS "dueDate" DATE;
-- Written by the database when the stage becomes done; cleared when it leaves done.
ALTER TABLE koala_practices ADD COLUMN IF NOT EXISTS "doneAt" TIMESTAMP(3);
-- The project's folder in the space memory, such as `progetti/sito-web`. Sealed with the company
-- key when content encryption is on. Empty on old practices until first used (see the service).
ALTER TABLE koala_practices ADD COLUMN IF NOT EXISTS "memoryFolder" TEXT
  CHECK ("memoryFolder" IS NULL OR char_length("memoryFolder") BETWEEN 1 AND 4000);
-- «Eliminati di recente»: a deleted project waits 30 days, then the worker removes it for good.
ALTER TABLE koala_practices ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE koala_practices ADD COLUMN IF NOT EXISTS "deletedByUserId" TEXT
  REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS koala_practices_deleted_idx ON koala_practices("deletedAt")
  WHERE "deletedAt" IS NOT NULL;

-- The same set as before, with one rule more: a deleted project is seen only by the owner and the
-- administrators, in person (to restore it), and never by background work.
CREATE OR REPLACE FUNCTION koala_visible_practices() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT p.id FROM public.koala_practices p
  WHERE p."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
    AND (COALESCE(current_setting('app.koala_work_practices', true), '') = ''
      OR p.id = ANY(string_to_array(
        substr(current_setting('app.koala_work_practices', true), length('scope:') + 1), ',')))
    AND (p."deletedAt" IS NULL OR (public.koala_practice_person_request()
      AND public.koala_practice_space_manager(p."spaceId")))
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

-- A project without a client: the person opening it needs no client they see.
DROP POLICY IF EXISTS koala_practice_insert ON koala_practices;
CREATE POLICY koala_practice_insert ON koala_practices FOR INSERT WITH CHECK (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND (SELECT koala_practice_person_request()) AND koala_practice_insider("spaceId")
  AND "createdByUserId" = NULLIF(current_setting('app.user_id', true), '')
  AND ("clientId" IS NULL OR "clientId" IN (SELECT koala_visible_clients())));

-- Stage time and deletion, written by the database from who acts. Only the owner or an
-- administrator, in person, deletes or restores a project; a deleted project changes no further.
CREATE OR REPLACE FUNCTION koala_project_row() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  -- Columns an account removal empties (ON DELETE SET NULL): never a change of the project.
  forgotten CONSTANT TEXT[] := ARRAY['createdByUserId', 'archivedByUserId', 'deletedByUserId'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."doneAt" := CASE WHEN NEW.stage = 'done' THEN CURRENT_TIMESTAMP END;
    NEW."deletedAt" := NULL;
    NEW."deletedByUserId" := NULL;
    RETURN NEW;
  END IF;
  IF NEW."deletedAt" IS DISTINCT FROM OLD."deletedAt" THEN
    IF NOT (public.app_rls_bypass() OR (public.koala_practice_person_request()
        AND public.koala_practice_space_manager(NEW."spaceId"))) THEN
      RAISE EXCEPTION 'koala project: only the owner or an administrator deletes a project'
        USING ERRCODE = '42501';
    END IF;
    IF (to_jsonb(NEW) - ARRAY['deletedAt'] - forgotten)
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['deletedAt'] - forgotten) THEN
      RAISE EXCEPTION 'koala project: delete or restore alone' USING ERRCODE = '23514';
    END IF;
    -- A person's deletion is dated by the database; the system (the worker, a repair) keeps
    -- the time it writes.
    IF NOT public.app_rls_bypass() THEN
      NEW."deletedAt" := CASE WHEN NEW."deletedAt" IS NOT NULL THEN CURRENT_TIMESTAMP END;
      NEW."deletedByUserId" := CASE WHEN NEW."deletedAt" IS NOT NULL
        THEN NULLIF(current_setting('app.user_id', true), '') END;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."deletedAt" IS NOT NULL AND NOT public.app_rls_bypass()
    AND (to_jsonb(NEW) - forgotten) IS DISTINCT FROM (to_jsonb(OLD) - forgotten) THEN
    RAISE EXCEPTION 'koala project: a deleted project is restored before it changes'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.stage IS DISTINCT FROM OLD.stage THEN
    NEW."doneAt" := CASE WHEN NEW.stage = 'done' THEN CURRENT_TIMESTAMP END;
  ELSE
    NEW."doneAt" := OLD."doneAt";
  END IF;
  -- Who deleted stays as written; only an account removal may empty it.
  IF NEW."deletedByUserId" IS NOT NULL THEN
    NEW."deletedByUserId" := OLD."deletedByUserId";
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_project_row ON koala_practices;
CREATE TRIGGER koala_project_row BEFORE INSERT OR UPDATE ON koala_practices
  FOR EACH ROW EXECUTE FUNCTION koala_project_row();

-- A chat is in one project at a time. Older practices may already share a chat; they stay.
CREATE OR REPLACE FUNCTION koala_project_one_per_chat() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."threadId" IS NULL OR NEW."removedAt" IS NOT NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('koala_project_chat:' || NEW."threadId"));
  IF EXISTS (SELECT 1 FROM public.koala_practice_work w
      WHERE w."threadId" = NEW."threadId" AND w."removedAt" IS NULL AND w.id <> NEW.id
        AND w."practiceId" <> NEW."practiceId") THEN
    RAISE EXCEPTION 'koala project: the chat is already in another project' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_project_one_per_chat ON koala_practice_work;
CREATE TRIGGER koala_project_one_per_chat BEFORE INSERT OR UPDATE OF "removedAt", "threadId"
  ON koala_practice_work FOR EACH ROW EXECUTE FUNCTION koala_project_one_per_chat();

-- Agents and teams assigned to a project. Assigning grants nobody an agent: the access barrier
-- (botId) still hides an agent from whoever may not use it.
CREATE TABLE IF NOT EXISTS koala_project_agents (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  "botId" TEXT REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "teamId" TEXT,
  "addedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId", "teamId") REFERENCES koala_agent_teams("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (num_nonnulls("botId", "teamId") = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS koala_project_agents_bot_key
  ON koala_project_agents("practiceId", "botId") WHERE "botId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS koala_project_agents_team_key
  ON koala_project_agents("practiceId", "teamId") WHERE "teamId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS koala_project_agents_bot_idx ON koala_project_agents("botId");

CREATE OR REPLACE FUNCTION koala_project_agent_space() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."botId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bots b
      WHERE b.id = NEW."botId" AND b."spaceId" = NEW."spaceId") THEN
    RAISE EXCEPTION 'koala project: the agent is not in this space' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_project_agent_space ON koala_project_agents;
CREATE TRIGGER koala_project_agent_space BEFORE INSERT OR UPDATE ON koala_project_agents
  FOR EACH ROW EXECUTE FUNCTION koala_project_agent_space();

-- «Fissa in alto»: each person pins for themselves.
CREATE TABLE IF NOT EXISTS koala_project_pins (
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "pinnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("practiceId", "userId"),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE koala_project_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_project_pins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_project_system ON koala_project_agents;
CREATE POLICY koala_project_system ON koala_project_agents USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_project_read ON koala_project_agents;
CREATE POLICY koala_project_read ON koala_project_agents FOR SELECT
  USING ("practiceId" IN (SELECT koala_visible_practices()));
DROP POLICY IF EXISTS koala_project_insert ON koala_project_agents;
CREATE POLICY koala_project_insert ON koala_project_agents FOR INSERT WITH CHECK (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND koala_practice_can_manage("practiceId")
  AND "addedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_project_delete ON koala_project_agents;
CREATE POLICY koala_project_delete ON koala_project_agents FOR DELETE
  USING (koala_practice_can_manage("practiceId"));

DROP POLICY IF EXISTS koala_project_system ON koala_project_pins;
CREATE POLICY koala_project_system ON koala_project_pins USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_project_own ON koala_project_pins;
CREATE POLICY koala_project_own ON koala_project_pins
  USING ("userId" = NULLIF(current_setting('app.user_id', true), '')
    AND "practiceId" IN (SELECT koala_visible_practices()))
  WITH CHECK ("userId" = NULLIF(current_setting('app.user_id', true), '')
    AND "spaceId" = NULLIF(current_setting('app.space_id', true), '')
    AND (SELECT koala_practice_person_request())
    AND "practiceId" IN (SELECT koala_visible_practices()));

-- koala_project_agents names an agent: the access barrier applies to it like to any other.
SELECT public.koala_refresh_barriers(ARRAY['koala_project_agents', 'koala_project_pins']);

REVOKE ALL ON FUNCTION koala_project_row() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_project_one_per_chat() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_project_agent_space() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_visible_practices() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_visible_practices() TO rakazo_app;
COMMIT;
