-- Koala fork, memoria fase 5, blocco A: named approvals that resume work.
-- Every approval names who approved what, when, from which channel and which version of the
-- object. Work that waits for a permission waits on a pending id: any channel (chat, email,
-- WhatsApp) answers that id, and the run resumes from the same point it paused at. An expired
-- or revoked permission restarts nothing, and an approval is good for that one action only.
-- Additive: two new tables, functions and triggers. No existing row changes; actions approved
-- before this migration keep running as before (they carry no named approval).
BEGIN;

-- The version an action approval names: the exact request it lets run. jsonb prints its keys
-- in one fixed order, so the same request always gives the same version.
CREATE OR REPLACE FUNCTION koala_effect_version(request jsonb) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT encode(sha256(convert_to(COALESCE(request, 'null'::jsonb)::text, 'UTF8')), 'hex')
$$;

-- Owner or company administrator of a space, for any person (not only the one asking).
CREATE OR REPLACE FUNCTION koala_space_manager_user(target_space TEXT, target_user TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.space_members m
    WHERE m."spaceId" = target_space AND m."userId" = target_user
      AND 'guest' <> ALL(regexp_split_to_array(m.role, '\s*,\s*'))
      AND ('owner' = ANY(regexp_split_to_array(m.role, '\s*,\s*'))
        OR EXISTS (SELECT 1 FROM public.koala_company_admins a
          WHERE a."spaceId" = m."spaceId" AND a."userId" = m."userId")))
$$;

-- The database owner's own login (migrations, maintenance, fixtures), never the application's.
CREATE OR REPLACE FUNCTION koala_maintenance_login() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = session_user
    AND (r.rolsuper OR NOT pg_has_role(session_user, 'rakazo_app', 'MEMBER')))
$$;

-- A person of the space asking in person: never an agent, a routine or the system.
CREATE OR REPLACE FUNCTION koala_approval_person(target_space TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_practice_person_request() AND NOT public.app_rls_bypass()
    AND target_space = NULLIF(current_setting('app.space_id', true), '')
    AND EXISTS (SELECT 1 FROM public.space_members s WHERE s."spaceId" = target_space
      AND s."userId" = NULLIF(current_setting('app.user_id', true), ''))
$$;

-- The practices a run works for: those given to its chat or routine, and for a helper those of
-- the run that delegated it. The same set the worker gives the run as its scope.
CREATE OR REPLACE FUNCTION koala_run_practices(target_run TEXT) RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH RECURSIVE chain AS (
    SELECT r.id, r."threadId", r."routineId", r."delegatedFromRunId", r."spaceId", 0 AS depth
      FROM public.runs r WHERE r.id = target_run
    UNION ALL
    SELECT parent.id, parent."threadId", parent."routineId", parent."delegatedFromRunId", parent."spaceId", chain.depth + 1
      FROM public.runs parent JOIN chain ON parent.id = chain."delegatedFromRunId"
      WHERE chain.depth < 16 AND parent."spaceId" = chain."spaceId"
  )
  SELECT DISTINCT w."practiceId" FROM public.koala_practice_work w
    JOIN public.koala_practices p ON p.id = w."practiceId" AND p.status = 'open'
    JOIN chain c ON c."spaceId" = w."spaceId" AND (w."threadId" = c."threadId" OR w."routineId" = c."routineId")
  WHERE w."removedAt" IS NULL
$$;

-- The pending id a waiting run carries for one action. Every channel answers this id.
CREATE TABLE IF NOT EXISTS koala_pending_approvals (
  id TEXT PRIMARY KEY CHECK (id ~ '^kp_[0-9a-f]{32}$'),
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "runId" TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "effectId" TEXT NOT NULL UNIQUE REFERENCES external_effects(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "threadId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  -- Who is asked: the person the run works for.
  "askedUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  -- The tool, as a code. Never the request itself.
  kind TEXT NOT NULL CHECK (kind ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  "subjectVersion" TEXT NOT NULL CHECK ("subjectVersion" ~ '^[0-9a-f]{64}$'),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'answered', 'expired', 'revoked')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "answeredAt" TIMESTAMP(3),
  "answeredChannel" TEXT,
  CHECK ((status = 'waiting') = ("answeredAt" IS NULL))
);
CREATE INDEX IF NOT EXISTS koala_pending_approvals_run_idx ON koala_pending_approvals("runId");
CREATE INDEX IF NOT EXISTS koala_pending_approvals_asked_idx ON koala_pending_approvals("spaceId", "askedUserId", status);

-- One named decision per version of an object: who, what, when, from where, which version.
CREATE TABLE IF NOT EXISTS koala_approvals (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "subjectKind" TEXT NOT NULL CHECK ("subjectKind" IN ('action', 'procedure_version', 'lesson', 'practice_fact', 'client_document')),
  "subjectId" TEXT NOT NULL,
  "subjectVersion" TEXT NOT NULL CHECK (char_length("subjectVersion") BETWEEN 1 AND 128),
  "practiceId" TEXT,
  "pendingId" TEXT REFERENCES koala_pending_approvals(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "runId" TEXT REFERENCES runs(id) ON DELETE SET NULL ON UPDATE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'denied')),
  "approverUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  -- Kept so the record still names who approved after that account goes.
  "approverName" TEXT NOT NULL CHECK (char_length("approverName") BETWEEN 1 AND 200),
  channel TEXT NOT NULL CHECK (channel IN ('chat', 'app', 'email', 'whatsapp', 'telegram', 'slack', 'sms', 'voice')),
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  state TEXT NOT NULL DEFAULT 'valid' CHECK (state IN ('valid', 'used', 'revoked')),
  "usedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "revokedReason" TEXT CHECK (char_length("revokedReason") <= 500),
  UNIQUE ("subjectKind", "subjectId", "subjectVersion"),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (decision = 'approved' OR state = 'valid'),
  CHECK ((state = 'used') = ("usedAt" IS NOT NULL)),
  CHECK ((state = 'revoked') = ("revokedAt" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS koala_approvals_space_idx ON koala_approvals("spaceId", "decidedAt");
CREATE INDEX IF NOT EXISTS koala_approvals_subject_idx ON koala_approvals("subjectKind", "subjectId");

-- Opens (or reopens) the pending id of an action, in the transaction that pauses its run.
CREATE OR REPLACE FUNCTION koala_pending_approval_open(target_effect TEXT, target_message TEXT, expires_in_ms BIGINT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  effect RECORD;
  waiting_id TEXT;
BEGIN
  SELECT e.id, e."spaceId", e."runId", e.kind, e.request, e.status, r."threadId", r."userId", r.status AS run_status
    INTO effect FROM public.external_effects e JOIN public.runs r ON r.id = e."runId"
    WHERE e.id = target_effect;
  -- Nothing to wait on (or not this space's): the pause goes on as before, without a pending id.
  IF effect.id IS NULL OR effect.status <> 'intended' OR effect.run_status <> 'waiting_input'
    OR (NOT public.app_rls_bypass()
      AND effect."spaceId" IS DISTINCT FROM NULLIF(current_setting('app.space_id', true), '')) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.koala_pending_approvals AS p
      (id, "spaceId", "runId", "effectId", "threadId", "messageId", "askedUserId", kind, "subjectVersion", "expiresAt")
    VALUES ('kp_' || replace(gen_random_uuid()::text, '-', ''), effect."spaceId", effect."runId", effect.id,
      effect."threadId", target_message, effect."userId",
      CASE WHEN effect.kind ~ '^[A-Za-z0-9_.:-]{1,128}$' THEN effect.kind ELSE 'tool' END,
      public.koala_effect_version(effect.request),
      CASE WHEN expires_in_ms IS NULL THEN NULL
        ELSE CURRENT_TIMESTAMP + make_interval(secs => expires_in_ms / 1000.0) END)
    ON CONFLICT ("effectId") DO UPDATE SET "messageId" = EXCLUDED."messageId",
      "subjectVersion" = EXCLUDED."subjectVersion", "expiresAt" = EXCLUDED."expiresAt"
      WHERE p.status = 'waiting'
    RETURNING p.id INTO waiting_id;
  IF waiting_id IS NULL THEN
    SELECT p.id INTO waiting_id FROM public.koala_pending_approvals p WHERE p."effectId" = effect.id;
  END IF;
  RETURN waiting_id;
END $$;

-- Ends a pending id that nobody answered in time. Nothing restarts from it.
CREATE OR REPLACE FUNCTION koala_pending_approval_expire(target_effect TEXT) RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH ended AS (
    UPDATE public.koala_pending_approvals SET status = 'expired', "answeredAt" = CURRENT_TIMESTAMP
      WHERE "effectId" = target_effect AND status = 'waiting' RETURNING id)
  SELECT EXISTS (SELECT 1 FROM ended)
$$;

-- A named decision is the person's own: their name, their space, the time of the database.
-- For an action it names the exact request the action now holds, and answers its pending id.
CREATE OR REPLACE FUNCTION koala_approval_named() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  person_name TEXT;
  effect RECORD;
  waiting RECORD;
BEGIN
  -- Maintenance writes rows as given; the application only ever names the person asking.
  IF public.koala_maintenance_login() THEN RETURN NEW; END IF;
  IF NOT public.koala_approval_person(NEW."spaceId") THEN
    RAISE EXCEPTION 'koala approvals: only a person of the space approves, in person' USING ERRCODE = '42501';
  END IF;
  SELECT NULLIF(btrim(u.name), '') INTO person_name FROM public."user" u WHERE u.id = actor;
  NEW."approverUserId" := actor;
  NEW."approverName" := left(COALESCE(person_name, 'Persona senza nome'), 200);
  NEW."decidedAt" := CURRENT_TIMESTAMP;
  NEW.state := 'valid';
  NEW."usedAt" := NULL; NEW."revokedAt" := NULL; NEW."revokedByUserId" := NULL; NEW."revokedReason" := NULL;
  IF NEW."subjectKind" = 'action' THEN
    SELECT e.id, e."spaceId", e."runId", e.status, e.request INTO effect
      FROM public.external_effects e WHERE e.id = NEW."subjectId";
    IF effect.id IS NULL OR effect."spaceId" <> NEW."spaceId"
      OR effect.status <> NEW.decision THEN
      RAISE EXCEPTION 'koala approvals: the action does not hold this decision' USING ERRCODE = '23514';
    END IF;
    NEW."subjectVersion" := public.koala_effect_version(effect.request);
    NEW."runId" := effect."runId";
    SELECT p.id, p.status, p."expiresAt" <= CURRENT_TIMESTAMP AS expired INTO waiting
      FROM public.koala_pending_approvals p WHERE p."effectId" = effect.id FOR UPDATE;
    IF waiting.id IS NOT NULL THEN
      IF waiting.status <> 'waiting' OR COALESCE(waiting.expired, false) THEN
        RAISE EXCEPTION 'koala approvals: this request is no longer waiting' USING ERRCODE = '23514';
      END IF;
      NEW."pendingId" := waiting.id;
      UPDATE public.koala_pending_approvals SET status = 'answered', "answeredAt" = CURRENT_TIMESTAMP,
        "answeredChannel" = NEW.channel WHERE id = waiting.id;
    ELSE
      NEW."pendingId" := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_approval_named ON koala_approvals;
CREATE TRIGGER koala_approval_named BEFORE INSERT ON koala_approvals
  FOR EACH ROW EXECUTE FUNCTION koala_approval_named();

-- What was decided never changes: an approval is only used once, or revoked before that.
CREATE OR REPLACE FUNCTION koala_approval_fixed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  movable CONSTANT text[] := ARRAY['state', 'usedAt', 'revokedAt', 'revokedByUserId', 'revokedReason',
    'approverUserId', 'pendingId', 'runId'];
BEGIN
  IF (to_jsonb(NEW) - movable) IS DISTINCT FROM (to_jsonb(OLD) - movable)
    OR (NEW."approverUserId" IS DISTINCT FROM OLD."approverUserId" AND NEW."approverUserId" IS NOT NULL)
    OR (NEW."pendingId" IS DISTINCT FROM OLD."pendingId" AND NEW."pendingId" IS NOT NULL)
    OR (NEW."runId" IS DISTINCT FROM OLD."runId" AND NEW."runId" IS NOT NULL)
    OR (NEW.state IS DISTINCT FROM OLD.state AND NOT (OLD.state = 'valid' AND NEW.state IN ('used', 'revoked')))
    OR (NEW.state = OLD.state AND (NEW."usedAt" IS DISTINCT FROM OLD."usedAt"
      OR NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt")) THEN
    RAISE EXCEPTION 'koala approvals: a decision is written once; it is used once or revoked' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_approval_fixed ON koala_approvals;
CREATE TRIGGER koala_approval_fixed BEFORE UPDATE ON koala_approvals
  FOR EACH ROW EXECUTE FUNCTION koala_approval_fixed();

-- At commit: an action a person approved holds a named approval of exactly its request.
-- The system (fixtures, maintenance) is exempt, as for every other barrier of the fork.
CREATE OR REPLACE FUNCTION koala_effect_needs_approval() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  now_status TEXT;
  now_request JSONB;
BEGIN
  IF public.app_rls_bypass() OR NEW.kind = 'request_secret' THEN RETURN NULL; END IF;
  SELECT e.status, e.request INTO now_status, now_request FROM public.external_effects e WHERE e.id = NEW.id;
  IF now_status IS DISTINCT FROM 'approved' THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.koala_approvals a
    WHERE a."subjectKind" = 'action' AND a."subjectId" = NEW.id AND a.decision = 'approved'
      AND a.state = 'valid' AND a."subjectVersion" = public.koala_effect_version(now_request)) THEN
    RAISE EXCEPTION 'koala approvals: an approved action needs a named approval of that exact request' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_effect_needs_approval ON external_effects;
CREATE CONSTRAINT TRIGGER koala_effect_needs_approval AFTER INSERT OR UPDATE OF status, request ON external_effects
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status = 'approved')
  EXECUTE FUNCTION koala_effect_needs_approval();

-- An approved action starts once, with the approval it was given: that approval is then used.
-- A revoked approval, or one for another request, never lets it start.
CREATE OR REPLACE FUNCTION koala_effect_uses_approval() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.koala_approvals a SET state = 'used', "usedAt" = CURRENT_TIMESTAMP
    WHERE a."subjectKind" = 'action' AND a."subjectId" = NEW.id AND a.decision = 'approved'
      AND a.state = 'valid' AND a."subjectVersion" = public.koala_effect_version(NEW.request);
  IF NOT FOUND AND EXISTS (SELECT 1 FROM public.koala_approvals a
    WHERE a."subjectKind" = 'action' AND a."subjectId" = NEW.id) THEN
    RAISE EXCEPTION 'koala approvals: this approval is used, revoked or for another request' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_effect_uses_approval ON external_effects;
CREATE TRIGGER koala_effect_uses_approval BEFORE UPDATE OF status ON external_effects
  FOR EACH ROW WHEN (OLD.status = 'approved' AND NEW.status = 'executing')
  EXECUTE FUNCTION koala_effect_uses_approval();

-- Revokes an approval not used yet: by whoever gave it, or the owner or an administrator.
-- A revoked action is denied, so the work that resumes never runs it.
CREATE OR REPLACE FUNCTION koala_approval_revoke(target_approval TEXT, reason TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  approval RECORD;
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
BEGIN
  SELECT a.* INTO approval FROM public.koala_approvals a WHERE a.id = target_approval;
  IF approval.id IS NULL OR NOT public.koala_approval_person(approval."spaceId")
    OR NOT (approval."approverUserId" = actor OR public.koala_space_manager_user(approval."spaceId", actor)) THEN
    RAISE EXCEPTION 'koala approvals: not permitted' USING ERRCODE = '42501';
  END IF;
  -- The action first, then the approval: the order in which an action that starts takes them.
  IF approval."subjectKind" = 'action' THEN
    PERFORM 1 FROM public.external_effects e WHERE e.id = approval."subjectId" FOR UPDATE;
  END IF;
  SELECT a.* INTO approval FROM public.koala_approvals a WHERE a.id = target_approval FOR UPDATE;
  -- The action may have started meanwhile: then the approval is already used.
  IF approval.decision <> 'approved' OR approval.state <> 'valid' THEN
    RETURN approval.state;
  END IF;
  UPDATE public.koala_approvals SET state = 'revoked', "revokedAt" = CURRENT_TIMESTAMP,
    "revokedByUserId" = actor, "revokedReason" = left(NULLIF(btrim(reason), ''), 500)
    WHERE id = target_approval;
  IF approval."subjectKind" = 'action' THEN
    UPDATE public.external_effects SET status = 'denied', result = jsonb_build_object(
        'error', 'The person withdrew this approval, so this was not done. Don''t retry in this run; mention it in your reply.',
        'revoked', true)
      WHERE id = approval."subjectId" AND status = 'approved';
    UPDATE public.koala_pending_approvals SET status = 'revoked' WHERE id = approval."pendingId";
  END IF;
  RETURN 'revoked';
END $$;

ALTER TABLE koala_pending_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_approvals_system ON koala_pending_approvals;
CREATE POLICY koala_approvals_system ON koala_pending_approvals USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_approvals_read ON koala_pending_approvals;
CREATE POLICY koala_approvals_read ON koala_pending_approvals FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND ("askedUserId" = NULLIF(current_setting('app.user_id', true), '')
    OR koala_practice_space_manager("spaceId")));

DROP POLICY IF EXISTS koala_approvals_system ON koala_approvals;
CREATE POLICY koala_approvals_system ON koala_approvals USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_approvals_read ON koala_approvals;
CREATE POLICY koala_approvals_read ON koala_approvals FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND ("approverUserId" = NULLIF(current_setting('app.user_id', true), '')
    OR koala_practice_space_manager("spaceId")
    OR ("practiceId" IS NOT NULL AND koala_memory_readable("spaceId", "practiceId"))));
DROP POLICY IF EXISTS koala_approvals_insert ON koala_approvals;
CREATE POLICY koala_approvals_insert ON koala_approvals FOR INSERT WITH CHECK (koala_approval_person("spaceId"));

-- The catalog helper can add a tenant-wide write policy to a new table that names a run.
-- Pending ids change only through their functions; decisions are never changed or deleted
-- by the application.
DROP POLICY IF EXISTS koala_pending_approvals_write ON koala_pending_approvals;
CREATE POLICY koala_pending_approvals_write ON koala_pending_approvals AS RESTRICTIVE FOR INSERT WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_pending_approvals_update ON koala_pending_approvals;
CREATE POLICY koala_pending_approvals_update ON koala_pending_approvals AS RESTRICTIVE FOR UPDATE USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_pending_approvals_delete ON koala_pending_approvals;
CREATE POLICY koala_pending_approvals_delete ON koala_pending_approvals AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_approvals_update ON koala_approvals;
CREATE POLICY koala_approvals_update ON koala_approvals AS RESTRICTIVE FOR UPDATE USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_approvals_delete ON koala_approvals;
CREATE POLICY koala_approvals_delete ON koala_approvals AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));

-- Both name a run, and the pending id a chat and its message: the fork's barriers apply.
SELECT public.koala_refresh_barriers(ARRAY['koala_pending_approvals', 'koala_approvals']);

REVOKE ALL ON FUNCTION koala_maintenance_login() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_space_manager_user(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_approval_person(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_run_practices(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_pending_approval_open(TEXT, TEXT, BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_pending_approval_expire(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_approval_named() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_effect_needs_approval() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_effect_uses_approval() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_approval_revoke(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_effect_version(JSONB) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_maintenance_login() TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_space_manager_user(TEXT, TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_approval_person(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_run_practices(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_pending_approval_open(TEXT, TEXT, BIGINT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_pending_approval_expire(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_approval_revoke(TEXT, TEXT) TO rakazo_app;
COMMIT;
