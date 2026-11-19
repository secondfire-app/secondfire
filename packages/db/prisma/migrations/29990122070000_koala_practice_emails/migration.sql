-- Koala fork, memoria fase 5, decisione di chi guida (19/11): an email with an attachment sent
-- from the chat or routine of a practice is an important outcome. It leaves only with the named
-- approval of that exact request (blocco A), never through «Consenti sempre» or the reviewer,
-- and once sent it is recorded among the practice's outcomes.
-- Additive: one function, triggers on external_effects, and koala_outcomes (new in fase 5, empty
-- in every installed copy) learns the new kind. No existing row changes.
BEGIN;

-- An email that sends something along: a tool that sends, replies or forwards mail, with a
-- non-empty argument for attachments or files. The same test as koalaIsAttachmentEmail in
-- packages/core/src/koala-practice-email.ts.
CREATE OR REPLACE FUNCTION koala_attachment_email(kind TEXT, request JSONB) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  WITH call AS (
    SELECT lower(COALESCE(request->>'toolName', kind)) AS name,
      CASE WHEN jsonb_typeof(request->'args') = 'object' THEN request->'args'
        WHEN jsonb_typeof(request->'arguments') = 'object' THEN request->'arguments'
        WHEN jsonb_typeof(request) = 'object' THEN request ELSE '{}'::jsonb END AS args
  )
  SELECT (c.name ~ '(mail|gmail|outlook)' AND c.name ~ '(send|reply|forward)')
    AND EXISTS (SELECT 1 FROM jsonb_each(c.args) e
      WHERE e.key ~* '(attach|file)' AND e.value NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb, 'false'::jsonb))
  FROM call c
$$;

ALTER TABLE koala_outcomes DROP CONSTRAINT IF EXISTS koala_outcomes_kind_check;
ALTER TABLE koala_outcomes ADD CONSTRAINT koala_outcomes_kind_check CHECK (kind IN ('client_document', 'practice_email'));
ALTER TABLE koala_outcomes ALTER COLUMN "artifactId" DROP NOT NULL;
ALTER TABLE koala_outcomes DROP CONSTRAINT IF EXISTS koala_outcomes_artifact_kind;
ALTER TABLE koala_outcomes ADD CONSTRAINT koala_outcomes_artifact_kind
  CHECK ((kind = 'client_document') = ("artifactId" IS NOT NULL));

-- The same life as before for a document; an email of a practice is recorded once it is sent,
-- with the named approval it left with.
CREATE OR REPLACE FUNCTION koala_outcome_lifecycle() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  move TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.kind = 'practice_email' THEN
      IF NEW.status <> 'delivered' OR NEW."effectId" IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.koala_approvals a JOIN public.external_effects e ON e.id = a."subjectId"
        WHERE a.id = NEW."approvalId" AND a."subjectKind" = 'action' AND a."subjectId" = NEW."effectId"
          AND a.decision = 'approved' AND a.state = 'used' AND e.status = 'completed') THEN
        RAISE EXCEPTION 'koala outcomes: an email of a practice is recorded once sent, with its approval' USING ERRCODE = '23514';
      END IF;
      NEW."decidedAt" := (SELECT a."decidedAt" FROM public.koala_approvals a WHERE a.id = NEW."approvalId");
      NEW."deliveredAt" := CURRENT_TIMESTAMP;
      RETURN NEW;
    END IF;
    IF NEW.status <> 'proposed' OR NEW."approvalId" IS NOT NULL THEN
      RAISE EXCEPTION 'koala outcomes: an outcome starts proposed' USING ERRCODE = '23514';
    END IF;
    SELECT a.hash INTO NEW."artifactHash" FROM public.artifacts a
      WHERE a.id = NEW."artifactId" AND a."spaceId" = NEW."spaceId";
    IF NEW."artifactHash" IS NULL THEN
      RAISE EXCEPTION 'koala outcomes: the document is not the company''s' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status', 'approvalId', 'effectId', 'decidedAt', 'deliveredAt', 'botId', 'runId', 'proposedByUserId'])
    IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'approvalId', 'effectId', 'decidedAt', 'deliveredAt', 'botId', 'runId', 'proposedByUserId']) THEN
    RAISE EXCEPTION 'koala outcomes: what an outcome is never changes' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF OLD.kind = 'practice_email' THEN
    RAISE EXCEPTION 'koala outcomes: a sent email stays as it was sent' USING ERRCODE = '23514';
  END IF;
  move := OLD.status || '>' || NEW.status;
  IF move = 'proposed>approved' THEN
    IF NOT public.koala_memory_can_confirm(NEW."spaceId", NEW."practiceId")
      OR NOT EXISTS (SELECT 1 FROM public.koala_approvals a WHERE a.id = NEW."approvalId"
        AND a."subjectKind" = 'client_document' AND a."subjectId" = NEW.id AND a.decision = 'approved'
        AND a.state = 'valid' AND a."subjectVersion" = NEW."artifactHash" AND a."approverUserId" = actor) THEN
      RAISE EXCEPTION 'koala outcomes: an authorized person approves a delivery by name' USING ERRCODE = '23514';
    END IF;
    NEW."decidedAt" := CURRENT_TIMESTAMP;
  ELSIF move = 'proposed>rejected' THEN
    IF NOT public.koala_memory_can_confirm(NEW."spaceId", NEW."practiceId") THEN
      RAISE EXCEPTION 'koala outcomes: an authorized person rejects a delivery' USING ERRCODE = '23514';
    END IF;
    NEW."decidedAt" := CURRENT_TIMESTAMP;
  ELSIF move = 'approved>delivered' THEN
    IF NOT EXISTS (SELECT 1 FROM public.artifacts f WHERE f.id = NEW."artifactId" AND f.hash = NEW."artifactHash")
      OR NEW."effectId" IS NULL THEN
      RAISE EXCEPTION 'koala outcomes: the document changed after it was approved' USING ERRCODE = '23514';
    END IF;
    UPDATE public.koala_approvals SET state = 'used', "usedAt" = CURRENT_TIMESTAMP
      WHERE id = NEW."approvalId" AND state = 'valid';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'koala outcomes: the approval is used or revoked' USING ERRCODE = '23514';
    END IF;
    NEW."deliveredAt" := CURRENT_TIMESTAMP;
  ELSE
    RAISE EXCEPTION 'koala outcomes: % is not a step', move USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- Before it starts: an email with an attachment of a practice's run leaves only as an action a
-- person approved by name (its approval is used by now, just before this trigger).
CREATE OR REPLACE FUNCTION koala_practice_email_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF public.koala_maintenance_login() THEN RETURN NEW; END IF;
  IF NOT public.koala_attachment_email(NEW.kind, NEW.request)
    OR NOT EXISTS (SELECT 1 FROM public.koala_run_practices(NEW."runId")) THEN
    RETURN NEW;
  END IF;
  IF OLD.status <> 'approved' OR NOT EXISTS (SELECT 1 FROM public.koala_approvals a
    WHERE a."subjectKind" = 'action' AND a."subjectId" = NEW.id AND a.decision = 'approved' AND a.state = 'used'
      AND a."subjectVersion" = public.koala_effect_version(NEW.request)) THEN
    RAISE EXCEPTION 'koala outcomes: an email with an attachment in a practice needs a named approval' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_practice_email_guard ON external_effects;
CREATE TRIGGER koala_practice_email_guard BEFORE UPDATE OF status ON external_effects
  FOR EACH ROW WHEN (NEW.status = 'executing' AND OLD.status IS DISTINCT FROM 'executing')
  EXECUTE FUNCTION koala_practice_email_guard();

-- Once sent: one outcome in each practice the run works for.
CREATE OR REPLACE FUNCTION koala_practice_email_sent() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  approval TEXT;
  run RECORD;
BEGIN
  IF NOT public.koala_attachment_email(NEW.kind, NEW.request) THEN RETURN NULL; END IF;
  SELECT a.id INTO approval FROM public.koala_approvals a
    WHERE a."subjectKind" = 'action' AND a."subjectId" = NEW.id AND a.decision = 'approved' AND a.state = 'used';
  IF approval IS NULL THEN RETURN NULL; END IF;
  SELECT r."botId", r."userId" INTO run FROM public.runs r WHERE r.id = NEW."runId";
  INSERT INTO public.koala_outcomes (id, "spaceId", "practiceId", kind, "artifactHash", "botId", "runId",
      "proposedByUserId", status, "approvalId", "effectId")
    SELECT gen_random_uuid()::text, NEW."spaceId", p, 'practice_email', public.koala_effect_version(NEW.request),
      run."botId", NEW."runId", run."userId", 'delivered', approval, NEW.id
    FROM public.koala_run_practices(NEW."runId") p;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_practice_email_sent ON external_effects;
CREATE TRIGGER koala_practice_email_sent AFTER UPDATE OF status ON external_effects
  FOR EACH ROW WHEN (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed')
  EXECUTE FUNCTION koala_practice_email_sent();

-- The event log names the kind of outcome: a document, or an email.
CREATE OR REPLACE FUNCTION koala_work_events_outcomes() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.koala_work_event(NEW."spaceId", NEW."practiceId", 'outcome',
      CASE NEW.kind WHEN 'practice_email' THEN 'email.' ELSE 'document.' END || NEW.status,
      NEW.kind, NEW.id, NEW."runId", NULL, NULL, '{}'::jsonb);
  END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION koala_practice_email_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_email_sent() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_attachment_email(TEXT, JSONB) TO rakazo_app;
COMMIT;
