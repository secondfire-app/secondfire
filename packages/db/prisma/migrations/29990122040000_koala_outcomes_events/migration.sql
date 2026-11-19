-- Koala fork, memoria fase 5, blocco E: important outcomes approved by name, and the event log.
-- An important outcome is a document delivered to a client, or a fact confirmed in a practice.
-- Before it leaves or becomes active, a person approves it by name (blocco A). Next to the
-- gateway's decision log (memoria fase 1), koala_work_events keeps queryable rows for work,
-- approvals, outcomes and loops: codes, ids, times and numbers, never what a message says.
-- Real errors become exam questions (koala_exam_questions) without any new model call.
-- Additive: new tables, functions and triggers (on runs only for status changes). No existing
-- row changes; facts confirmed before this migration keep their state.
BEGIN;

-- The version of a fact: what it says and when it holds, as written once.
CREATE OR REPLACE FUNCTION koala_fact_version(target_fact TEXT) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT encode(sha256(convert_to(concat_ws('|', f.subject, f.statement, COALESCE(f."valueSha256", ''),
    COALESCE(f."validFrom"::text, ''), COALESCE(f."validTo"::text, '')), 'UTF8')), 'hex')
  FROM public.koala_memory_facts f WHERE f.id = target_fact
$$;

-- A fact becomes confirmed (and so active) only with the named approval of the person who
-- confirms it, for that version. The approval is then used.
CREATE OR REPLACE FUNCTION koala_memory_fact_named() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
BEGIN
  IF public.koala_maintenance_login() OR public.app_rls_bypass() THEN RETURN NEW; END IF;
  IF NOT (OLD.status = 'proposed' AND NEW.status IN ('confirmed', 'active')) THEN RETURN NEW; END IF;
  UPDATE public.koala_approvals a SET state = 'used', "usedAt" = CURRENT_TIMESTAMP
    WHERE a."subjectKind" = 'practice_fact' AND a."subjectId" = NEW.id AND a.decision = 'approved'
      AND a.state = 'valid' AND a."approverUserId" = actor
      AND a."subjectVersion" = public.koala_fact_version(NEW.id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'koala memory: a confirmed fact needs the named approval of who confirms it' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_memory_fact_named ON koala_memory_facts;
CREATE TRIGGER koala_memory_fact_named BEFORE UPDATE OF status ON koala_memory_facts
  FOR EACH ROW EXECUTE FUNCTION koala_memory_fact_named();

-- A document for a client: proposed, approved by name for that exact file, then delivered once.
CREATE TABLE IF NOT EXISTS koala_outcomes (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "clientId" TEXT,
  "practiceId" TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('client_document')),
  "artifactId" TEXT NOT NULL REFERENCES artifacts(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  -- The file's hash when proposed: the version the approval names.
  "artifactHash" TEXT NOT NULL CHECK (char_length("artifactHash") BETWEEN 1 AND 128),
  "botId" TEXT REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "runId" TEXT REFERENCES runs(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "proposedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'rejected', 'delivered')),
  "approvalId" TEXT REFERENCES koala_approvals(id) ON DELETE SET NULL,
  "effectId" TEXT REFERENCES external_effects(id) ON DELETE SET NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_outcomes_practice_idx ON koala_outcomes("practiceId", status);
DROP TRIGGER IF EXISTS koala_memory_owner ON koala_outcomes;
CREATE TRIGGER koala_memory_owner BEFORE INSERT OR UPDATE ON koala_outcomes
  FOR EACH ROW EXECUTE FUNCTION koala_memory_owner();

CREATE OR REPLACE FUNCTION koala_outcome_lifecycle() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  move TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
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
    -- The same file the person approved, sent once: the approval is used by this delivery.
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
DROP TRIGGER IF EXISTS koala_outcome_lifecycle ON koala_outcomes;
CREATE TRIGGER koala_outcome_lifecycle BEFORE INSERT OR UPDATE ON koala_outcomes
  FOR EACH ROW EXECUTE FUNCTION koala_outcome_lifecycle();

-- Real errors made into exam questions, offline: the question as the exam format writes it.
CREATE TABLE IF NOT EXISTS koala_exam_questions (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "clientId" TEXT,
  "practiceId" TEXT NOT NULL,
  -- What it was harvested from, once: a person's correction of an agent's fact.
  "fromKind" TEXT NOT NULL CHECK ("fromKind" IN ('fact_correction')),
  "fromId" TEXT NOT NULL,
  -- Sealed with the company key when content encryption is on.
  question TEXT NOT NULL,
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("fromKind", "fromId"),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
DROP TRIGGER IF EXISTS koala_memory_owner ON koala_exam_questions;
CREATE TRIGGER koala_memory_owner BEFORE INSERT OR UPDATE ON koala_exam_questions
  FOR EACH ROW EXECUTE FUNCTION koala_memory_owner();

-- The event log. Codes, ids, times and numbers only: no column can hold what a message says.
CREATE TABLE IF NOT EXISTS koala_work_events (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "practiceId" TEXT,
  "at" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  category TEXT NOT NULL CHECK (category IN ('job', 'approval', 'outcome', 'loop', 'exam')),
  event TEXT NOT NULL CHECK (event ~ '^[a-z_]+\.[a-z_]+$'),
  "subjectKind" TEXT NOT NULL CHECK ("subjectKind" ~ '^[a-z_]{1,40}$'),
  "subjectId" TEXT NOT NULL CHECK (char_length("subjectId") <= 200),
  "runId" TEXT,
  "actorUserId" TEXT,
  "actorKind" TEXT NOT NULL CHECK ("actorKind" IN ('person', 'agent', 'system')),
  channel TEXT CHECK (channel IS NULL OR channel ~ '^[a-z]{1,20}$'),
  -- A code such as a trigger or a budget, never free text.
  detail TEXT CHECK (detail IS NULL OR detail ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  metrics JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metrics) = 'object')
);
CREATE INDEX IF NOT EXISTS koala_work_events_space_idx ON koala_work_events("spaceId", category, "at");
CREATE INDEX IF NOT EXISTS koala_work_events_subject_idx ON koala_work_events("subjectKind", "subjectId", "at");

-- Numbers and true or false only, so a metric can never carry text.
CREATE OR REPLACE FUNCTION koala_work_events_numbers(metrics JSONB) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT NOT EXISTS (SELECT 1 FROM jsonb_each(metrics) m WHERE jsonb_typeof(m.value) NOT IN ('number', 'boolean'))
$$;
ALTER TABLE koala_work_events DROP CONSTRAINT IF EXISTS koala_work_events_metrics_numbers;
ALTER TABLE koala_work_events ADD CONSTRAINT koala_work_events_metrics_numbers CHECK (koala_work_events_numbers(metrics));

CREATE OR REPLACE FUNCTION koala_work_event(target_space TEXT, target_practice TEXT, p_category TEXT,
  p_event TEXT, p_subject_kind TEXT, p_subject TEXT, p_run TEXT, p_channel TEXT, p_detail TEXT, p_metrics JSONB)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.koala_work_events (id, "spaceId", "practiceId", category, event, "subjectKind",
      "subjectId", "runId", "actorUserId", "actorKind", channel, detail, metrics)
    SELECT gen_random_uuid()::text, target_space, target_practice, p_category, p_event, p_subject_kind,
      p_subject, p_run, NULLIF(current_setting('app.user_id', true), ''),
      CASE WHEN public.koala_practice_person_request() AND NOT public.app_rls_bypass() THEN 'person'
        WHEN NULLIF(current_setting('app.user_id', true), '') IS NOT NULL AND NOT public.app_rls_bypass() THEN 'agent'
        ELSE 'system' END,
      p_channel, CASE WHEN p_detail ~ '^[A-Za-z0-9_.:-]{1,80}$' THEN p_detail END, COALESCE(p_metrics, '{}'::jsonb)
    WHERE EXISTS (SELECT 1 FROM public.spaces s WHERE s.id = target_space)
$$;

-- Work: every change of a run's status.
CREATE OR REPLACE FUNCTION koala_work_events_runs() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.koala_work_event(NEW."spaceId", NULL, 'job',
    'job.' || CASE WHEN NEW.status ~ '^[a-z_]+$' THEN NEW.status ELSE 'other' END,
    'run', NEW.id, NEW.id, NULL, NEW.trigger, '{}'::jsonb);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_work_events_runs ON runs;
CREATE TRIGGER koala_work_events_runs AFTER INSERT OR UPDATE OF status ON runs
  FOR EACH ROW WHEN (pg_trigger_depth() < 8)
  EXECUTE FUNCTION koala_work_events_runs();

-- Approvals: asked, decided (who and from where are on the approval), used, revoked, expired.
CREATE OR REPLACE FUNCTION koala_work_events_pending() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.koala_work_event(NEW."spaceId", NULL, 'approval', 'approval.requested', 'action',
      NEW."effectId", NEW."runId", NULL, NEW.kind, jsonb_build_object('expires', NEW."expiresAt" IS NOT NULL));
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('expired', 'revoked') THEN
    PERFORM public.koala_work_event(NEW."spaceId", NULL, 'approval', 'approval.' || NEW.status, 'action',
      NEW."effectId", NEW."runId", NEW."answeredChannel", NEW.kind, '{}'::jsonb);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_work_events_pending ON koala_pending_approvals;
CREATE TRIGGER koala_work_events_pending AFTER INSERT OR UPDATE OF status ON koala_pending_approvals
  FOR EACH ROW EXECUTE FUNCTION koala_work_events_pending();

CREATE OR REPLACE FUNCTION koala_work_events_approvals() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.koala_work_event(NEW."spaceId", NEW."practiceId", 'approval', 'approval.' || NEW.decision,
      NEW."subjectKind", NEW."subjectId", NEW."runId", NEW.channel, NULL, '{}'::jsonb);
  ELSIF NEW.state IS DISTINCT FROM OLD.state THEN
    PERFORM public.koala_work_event(NEW."spaceId", NEW."practiceId", 'approval', 'approval.' || NEW.state,
      NEW."subjectKind", NEW."subjectId", NEW."runId", NULL, NULL, '{}'::jsonb);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_work_events_approvals ON koala_approvals;
CREATE TRIGGER koala_work_events_approvals AFTER INSERT OR UPDATE OF state ON koala_approvals
  FOR EACH ROW EXECUTE FUNCTION koala_work_events_approvals();

-- Outcomes: a confirmed fact, a document proposed, approved, rejected, delivered.
CREATE OR REPLACE FUNCTION koala_work_events_facts() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('confirmed', 'active', 'rejected', 'revoked') THEN
    PERFORM public.koala_work_event(NEW."spaceId", NEW."practiceId", 'outcome', 'fact.' || NEW.status,
      'practice_fact', NEW.id, NULL, NULL, NULL, '{}'::jsonb);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_work_events_facts ON koala_memory_facts;
CREATE TRIGGER koala_work_events_facts AFTER UPDATE OF status ON koala_memory_facts
  FOR EACH ROW EXECUTE FUNCTION koala_work_events_facts();

CREATE OR REPLACE FUNCTION koala_work_events_outcomes() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.koala_work_event(NEW."spaceId", NEW."practiceId", 'outcome', 'document.' || NEW.status,
      'client_document', NEW.id, NEW."runId", NULL, NULL, '{}'::jsonb);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_work_events_outcomes ON koala_outcomes;
CREATE TRIGGER koala_work_events_outcomes AFTER INSERT OR UPDATE OF status ON koala_outcomes
  FOR EACH ROW EXECUTE FUNCTION koala_work_events_outcomes();

-- Loops: how each one started and ended, with its numbers.
CREATE OR REPLACE FUNCTION koala_work_events_loops() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.koala_work_event(NEW."spaceId", NULL, 'loop', 'loop.started', 'loop', NEW.id, NEW."runId",
      NULL, NEW.kind, jsonb_strip_nulls(jsonb_build_object('maxRounds', NEW."maxRounds", 'maxMs', NEW."maxMs",
        'maxTokens', NEW."maxTokens", 'goal', NEW.goal, 'baseline', NEW.baseline)));
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.koala_work_event(NEW."spaceId", NULL, 'loop', 'loop.' || NEW.status, 'loop', NEW.id,
      NEW."runId", NULL, NEW."budgetSpent", jsonb_build_object('rounds', NEW.rounds, 'best', NEW.best,
        'tokens', NEW."tokensUsed"));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_work_events_loops ON koala_work_loops;
CREATE TRIGGER koala_work_events_loops AFTER INSERT OR UPDATE OF status ON koala_work_loops
  FOR EACH ROW EXECUTE FUNCTION koala_work_events_loops();

CREATE OR REPLACE FUNCTION koala_work_events_exam() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.koala_work_event(NEW."spaceId", NEW."practiceId", 'exam', 'exam.harvested',
    'exam_question', NEW.id, NULL, NULL, NEW."fromKind", '{}'::jsonb);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_work_events_exam ON koala_exam_questions;
CREATE TRIGGER koala_work_events_exam AFTER INSERT ON koala_exam_questions
  FOR EACH ROW EXECUTE FUNCTION koala_work_events_exam();

ALTER TABLE koala_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_work_events ENABLE ROW LEVEL SECURITY;
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['koala_outcomes', 'koala_exam_questions', 'koala_work_events'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS koala_outcomes_system ON %I', t);
    EXECUTE format('CREATE POLICY koala_outcomes_system ON %I USING ((SELECT app_rls_bypass()))', t);
  END LOOP;
END $$;
DROP POLICY IF EXISTS koala_outcomes_read ON koala_outcomes;
CREATE POLICY koala_outcomes_read ON koala_outcomes FOR SELECT USING (koala_memory_readable("spaceId", "practiceId"));
DROP POLICY IF EXISTS koala_outcomes_insert ON koala_outcomes;
CREATE POLICY koala_outcomes_insert ON koala_outcomes FOR INSERT WITH CHECK (koala_memory_can_contribute("spaceId", "practiceId"));
DROP POLICY IF EXISTS koala_outcomes_update ON koala_outcomes;
CREATE POLICY koala_outcomes_update ON koala_outcomes FOR UPDATE
  USING (koala_memory_readable("spaceId", "practiceId")) WITH CHECK (koala_memory_readable("spaceId", "practiceId"));
DROP POLICY IF EXISTS koala_outcomes_delete ON koala_outcomes;
CREATE POLICY koala_outcomes_delete ON koala_outcomes AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));

DROP POLICY IF EXISTS koala_exam_questions_read ON koala_exam_questions;
CREATE POLICY koala_exam_questions_read ON koala_exam_questions FOR SELECT USING (koala_memory_readable("spaceId", "practiceId"));
DROP POLICY IF EXISTS koala_exam_questions_insert ON koala_exam_questions;
CREATE POLICY koala_exam_questions_insert ON koala_exam_questions FOR INSERT WITH CHECK (koala_memory_can_confirm("spaceId", "practiceId"));
DROP POLICY IF EXISTS koala_exam_questions_update ON koala_exam_questions;
CREATE POLICY koala_exam_questions_update ON koala_exam_questions AS RESTRICTIVE FOR UPDATE USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_exam_questions_delete ON koala_exam_questions;
CREATE POLICY koala_exam_questions_delete ON koala_exam_questions AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));

-- The owner and the administrators query the log of their company; it is written only by the
-- triggers above and never changed.
DROP POLICY IF EXISTS koala_work_events_read ON koala_work_events;
CREATE POLICY koala_work_events_read ON koala_work_events FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '') AND koala_practice_space_manager("spaceId"));
DROP POLICY IF EXISTS koala_work_events_write ON koala_work_events;
CREATE POLICY koala_work_events_write ON koala_work_events AS RESTRICTIVE FOR INSERT WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_work_events_update ON koala_work_events;
CREATE POLICY koala_work_events_update ON koala_work_events AS RESTRICTIVE FOR UPDATE USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_work_events_delete ON koala_work_events;
CREATE POLICY koala_work_events_delete ON koala_work_events AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));

SELECT public.koala_refresh_barriers(ARRAY['koala_outcomes', 'koala_work_events']);

REVOKE ALL ON FUNCTION koala_fact_version(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_memory_fact_named() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_outcome_lifecycle() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_work_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_work_events_runs() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_work_events_pending() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_work_events_approvals() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_work_events_facts() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_work_events_outcomes() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_work_events_loops() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_work_events_exam() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_fact_version(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_work_events_numbers(JSONB) TO rakazo_app;
COMMIT;
