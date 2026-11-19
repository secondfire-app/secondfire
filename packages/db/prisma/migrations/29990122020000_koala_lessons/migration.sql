-- Koala fork, memoria fase 5, blocco C: lessons, rules worth reusing without client data. A
-- lesson starts from «Correggi e ricorda» (a check) or from the memory of a practice, and is
-- born proposed. An authorized person confirms it by name. Before it is active for everyone it
-- passes the exam on held-out questions (in code, not here: the database keeps the verdict),
-- and a check written in code keeps a lesson that carries a client's names, data or citations
-- private to its practice. Its text is a derivation (koala_memory_derivations, kind `lesson`):
-- revoking it, or what it comes from, follows the derivation table of memoria fase 2.
-- Additive: one table, functions and triggers. No existing row changes.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_lessons (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- The practice it belongs to: required for a private lesson, else where it came from, if any.
  "practiceId" TEXT,
  -- Its text as a derivation. Absent only while a lesson that names a client has no practice
  -- to be private to: then it can never become active.
  "derivationId" TEXT UNIQUE REFERENCES koala_memory_derivations(id) ON DELETE CASCADE,
  -- «Correggi e ricorda» it starts from. A plain reference: deleting the check keeps the lesson.
  "checkId" TEXT,
  "botId" TEXT REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "proposedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  -- Sealed with the company key when content encryption is on.
  content TEXT NOT NULL,
  "contentSha256" TEXT NOT NULL CHECK ("contentSha256" ~ '^[0-9a-f]{64}$'),
  origin TEXT NOT NULL CHECK (origin IN ('person', 'agent')),
  scope TEXT NOT NULL CHECK (scope IN ('common', 'practice')),
  status TEXT NOT NULL CHECK (status IN ('proposed', 'active', 'rejected', 'revoked')),
  -- The check written in code: what it found, as codes only (never the data it found).
  privacy TEXT NOT NULL DEFAULT 'unchecked' CHECK (privacy IN ('unchecked', 'clean', 'client_data')),
  "privacyReasons" TEXT[] NOT NULL DEFAULT '{}'
    CHECK (array_to_string("privacyReasons", ',') ~ '^[a-z,-]*$'),
  -- The exam on held-out questions: numbers and the reason, never questions or answers.
  "examPassed" BOOLEAN,
  exam JSONB CHECK (exam IS NULL OR jsonb_typeof(exam) = 'object'),
  "examReason" TEXT CHECK (char_length("examReason") <= 1000),
  "examAt" TIMESTAMP(3),
  "approvalId" TEXT REFERENCES koala_approvals(id) ON DELETE SET NULL,
  "activatedAt" TIMESTAMP(3),
  "rejectedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "rejectedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (scope = 'common' OR "practiceId" IS NOT NULL),
  CHECK (status <> 'active' OR "derivationId" IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS koala_lessons_space_idx ON koala_lessons("spaceId", status, scope);
CREATE INDEX IF NOT EXISTS koala_lessons_practice_idx ON koala_lessons("practiceId", status);

-- Who confirms or rejects: for everyone, the owner or an administrator; for one practice, an
-- authorized person of that practice. Always in person.
CREATE OR REPLACE FUNCTION koala_lesson_can_decide(target_space TEXT, target_scope TEXT, target_practice TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN target_scope = 'common'
    THEN public.koala_approval_person(target_space)
      AND public.koala_space_manager_user(target_space, NULLIF(current_setting('app.user_id', true), ''))
    ELSE public.koala_memory_can_confirm(target_space, target_practice) END
$$;

-- The life of a lesson, enforced for every caller. Active needs the person's named approval of
-- this exact text; active for everyone also needs a clean check and a passed exam.
CREATE OR REPLACE FUNCTION koala_lesson_lifecycle() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  fixed CONSTANT text[] := ARRAY['id', 'spaceId', 'practiceId', 'scope', 'content', 'contentSha256',
    'origin', 'checkId', 'createdAt', 'proposedByUserId', 'botId'];
  move TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'proposed' OR NEW."approvalId" IS NOT NULL OR NEW."examPassed" IS NOT NULL THEN
      RAISE EXCEPTION 'koala lessons: a lesson is born proposed' USING ERRCODE = '23514';
    END IF;
    IF NEW.origin = 'person' AND NOT (public.koala_practice_person_request() AND NOT public.app_rls_bypass()) THEN
      RAISE EXCEPTION 'koala lessons: only a person proposes as a person' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := CURRENT_TIMESTAMP;
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(fixed) f WHERE f NOT IN ('proposedByUserId', 'botId')
      AND to_jsonb(NEW) -> f IS DISTINCT FROM to_jsonb(OLD) -> f)
    OR (NEW."proposedByUserId" IS DISTINCT FROM OLD."proposedByUserId" AND NEW."proposedByUserId" IS NOT NULL)
    OR (NEW."botId" IS DISTINCT FROM OLD."botId" AND NEW."botId" IS NOT NULL) THEN
    RAISE EXCEPTION 'koala lessons: what a lesson says never changes; propose a new one' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = OLD.status THEN
    -- While it is proposed the check, the exam and its derivation may still be filled in.
    IF OLD.status <> 'proposed' AND (to_jsonb(NEW) - ARRAY['proposedByUserId', 'botId'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['proposedByUserId', 'botId']) THEN
      RAISE EXCEPTION 'koala lessons: a decided lesson stays as it was decided' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  move := OLD.status || '>' || NEW.status;
  IF move = 'proposed>active' THEN
    IF NOT public.koala_lesson_can_decide(NEW."spaceId", NEW.scope, NEW."practiceId")
      OR NOT EXISTS (SELECT 1 FROM public.koala_approvals a WHERE a.id = NEW."approvalId"
        AND a."subjectKind" = 'lesson' AND a."subjectId" = NEW.id AND a.decision = 'approved'
        AND a."subjectVersion" = NEW."contentSha256" AND a."approverUserId" = actor) THEN
      RAISE EXCEPTION 'koala lessons: an authorized person confirms a lesson by name' USING ERRCODE = '23514';
    END IF;
    IF NEW.scope = 'common' AND (NEW.privacy <> 'clean' OR NEW."examPassed" IS DISTINCT FROM true) THEN
      RAISE EXCEPTION 'koala lessons: a lesson for everyone needs a clean check and a passed exam' USING ERRCODE = '23514';
    END IF;
    IF NEW."derivationId" IS NULL OR EXISTS (SELECT 1 FROM public.koala_memory_derivations d
      WHERE d.id = NEW."derivationId" AND (d."revokedAt" IS NOT NULL OR d.kind <> 'lesson'
        OR d."practiceId" IS DISTINCT FROM CASE WHEN NEW.scope = 'common' THEN NULL ELSE NEW."practiceId" END)) THEN
      RAISE EXCEPTION 'koala lessons: the lesson text is not where it would be read' USING ERRCODE = '23514';
    END IF;
    NEW."activatedAt" := CURRENT_TIMESTAMP;
  ELSIF move = 'proposed>rejected' THEN
    IF NOT public.koala_lesson_can_decide(NEW."spaceId", NEW.scope, NEW."practiceId") THEN
      RAISE EXCEPTION 'koala lessons: an authorized person rejects a lesson' USING ERRCODE = '23514';
    END IF;
    NEW."rejectedByUserId" := actor; NEW."rejectedAt" := CURRENT_TIMESTAMP;
  ELSIF NEW.status = 'revoked' AND OLD.status IN ('proposed', 'active') THEN
    -- Only when its text left every answer: the derivation table decides, for everyone.
    IF NOT EXISTS (SELECT 1 FROM public.koala_memory_derivations d
      WHERE d.id = OLD."derivationId" AND d."revokedAt" IS NOT NULL) THEN
      RAISE EXCEPTION 'koala lessons: a lesson is revoked through its derivation' USING ERRCODE = '23514';
    END IF;
    NEW."revokedAt" := CURRENT_TIMESTAMP;
  ELSE
    RAISE EXCEPTION 'koala lessons: % is not a step of the life of a lesson', move USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_lesson_lifecycle ON koala_lessons;
CREATE TRIGGER koala_lesson_lifecycle BEFORE INSERT OR UPDATE ON koala_lessons
  FOR EACH ROW EXECUTE FUNCTION koala_lesson_lifecycle();

DROP TRIGGER IF EXISTS koala_memory_owner ON koala_lessons;
CREATE TRIGGER koala_memory_owner BEFORE INSERT OR UPDATE ON koala_lessons
  FOR EACH ROW EXECUTE FUNCTION koala_memory_owner();

-- A revoked derivation takes its lesson out: revoking the lesson, or what it was made from.
CREATE OR REPLACE FUNCTION koala_lesson_follows_derivation() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.koala_lessons SET status = 'revoked'
    WHERE "derivationId" = NEW.id AND status IN ('proposed', 'active');
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_lesson_follows_derivation ON koala_memory_derivations;
CREATE TRIGGER koala_lesson_follows_derivation AFTER UPDATE OF "revokedAt" ON koala_memory_derivations
  FOR EACH ROW WHEN (NEW.kind = 'lesson' AND OLD."revokedAt" IS NULL AND NEW."revokedAt" IS NOT NULL)
  EXECUTE FUNCTION koala_lesson_follows_derivation();

ALTER TABLE koala_lessons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_lessons_system ON koala_lessons;
CREATE POLICY koala_lessons_system ON koala_lessons USING ((SELECT app_rls_bypass()));
-- Read: a lesson for everyone by the company's people; a private one by those who see its
-- practice; one that names a client and has nowhere private to go by its proposer and managers.
DROP POLICY IF EXISTS koala_lessons_read ON koala_lessons;
CREATE POLICY koala_lessons_read ON koala_lessons FOR SELECT USING (
  status <> 'revoked' AND "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND CASE
    WHEN scope = 'practice' THEN koala_memory_readable("spaceId", "practiceId")
    WHEN privacy = 'client_data' THEN "proposedByUserId" = NULLIF(current_setting('app.user_id', true), '')
      OR koala_practice_space_manager("spaceId")
    ELSE koala_memory_space_reader("spaceId") END);
DROP POLICY IF EXISTS koala_lessons_insert ON koala_lessons;
CREATE POLICY koala_lessons_insert ON koala_lessons FOR INSERT WITH CHECK (
  koala_memory_can_contribute("spaceId", "practiceId"));
DROP POLICY IF EXISTS koala_lessons_update ON koala_lessons;
CREATE POLICY koala_lessons_update ON koala_lessons FOR UPDATE
  USING (koala_memory_can_contribute("spaceId", "practiceId"))
  WITH CHECK (koala_memory_can_contribute("spaceId", "practiceId"));
DROP POLICY IF EXISTS koala_lessons_delete ON koala_lessons;
CREATE POLICY koala_lessons_delete ON koala_lessons AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));
-- A lesson names the agent it came from: the agent barrier applies.
SELECT public.koala_refresh_barriers(ARRAY['koala_lessons']);

REVOKE ALL ON FUNCTION koala_lesson_can_decide(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_lesson_lifecycle() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_lesson_follows_derivation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_lesson_can_decide(TEXT, TEXT, TEXT) TO rakazo_app;
COMMIT;
