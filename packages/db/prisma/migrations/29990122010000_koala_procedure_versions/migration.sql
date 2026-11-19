-- Koala fork, memoria fase 5, blocco B: procedures (agent skills written by people or agents)
-- with versions. Every change is a new version. The active version is the one the owner or a
-- company administrator approved, with a named approval. An agent, a routine or content from
-- outside (email, web, documents) never changes a procedure: it can only propose a change,
-- which waits until the owner or an administrator approves it. A previous version can be made
-- active again, and the history says who changed what.
-- Additive: one table, functions and triggers. No existing row changes: the first change to a
-- procedure that predates this migration records its current text as the baseline version.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_procedure_versions (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- The procedure. No foreign key: its history outlives it. Null for a proposed new one.
  "skillId" TEXT,
  -- One line of versions per procedure: its id once it exists, else the proposal's own id.
  "lineageId" TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  -- Whose procedure it is: the agent_skills owner.
  "ownerUserId" TEXT,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  description TEXT NOT NULL CHECK (char_length(description) <= 2000),
  content TEXT NOT NULL CHECK (char_length(content) <= 100000),
  "contentSha256" TEXT NOT NULL CHECK ("contentSha256" ~ '^[0-9a-f]{64}$'),
  change TEXT NOT NULL CHECK (change IN ('baseline', 'create', 'update', 'restore', 'delete')),
  status TEXT NOT NULL CHECK (status IN ('proposed', 'active', 'superseded', 'rejected', 'retired')),
  origin TEXT NOT NULL CHECK (origin IN ('person', 'agent', 'system')),
  "byUserId" TEXT,
  "byBotId" TEXT,
  "runId" TEXT,
  "basedOnId" TEXT REFERENCES koala_procedure_versions(id) ON DELETE SET NULL,
  -- The named approval that made it active (its own, or the person's approval of the action).
  "approvalId" TEXT REFERENCES koala_approvals(id) ON DELETE SET NULL,
  "decidedByUserId" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("lineageId", version)
);
CREATE UNIQUE INDEX IF NOT EXISTS koala_procedure_versions_one_active
  ON koala_procedure_versions("lineageId") WHERE status = 'active';
CREATE INDEX IF NOT EXISTS koala_procedure_versions_space_idx
  ON koala_procedure_versions("spaceId", status, "createdAt");

CREATE OR REPLACE FUNCTION koala_procedure_sha(content TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT encode(sha256(convert_to(content, 'UTF8')), 'hex')
$$;

-- What the database is told about the change being written, for the triggers below.
CREATE OR REPLACE FUNCTION koala_procedure_setting(name TEXT) RETURNS TEXT
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT NULLIF(current_setting('koala.procedure_' || name, true), '')
$$;

-- A manager's named approval of the agent's action that is writing this procedure right now:
-- an approved skill action of this person's run, in this space, that names the procedure.
CREATE OR REPLACE FUNCTION koala_procedure_action_approval(target_space TEXT, owner_user TEXT,
  target_skill TEXT, names TEXT[]) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT a.id FROM public.koala_approvals a
    JOIN public.external_effects e ON e.id = a."subjectId"
    JOIN public.runs r ON r.id = e."runId"
  WHERE a."subjectKind" = 'action' AND a.decision = 'approved' AND a.state = 'used'
    AND e.status = 'executing' AND e.kind IN ('skill_create', 'skill_update', 'skill_delete')
    AND e."spaceId" = target_space AND r."spaceId" = target_space AND r."userId" = owner_user
    AND r.status = 'running'
    AND public.koala_space_manager_user(target_space, a."approverUserId")
    AND (e.request->>'skillId' = target_skill
      OR lower(COALESCE(e.request->>'newName', '')) = ANY(names)
      OR lower(COALESCE(e.request->>'name', '')) = ANY(names)
      OR EXISTS (SELECT 1 FROM unnest(names) n
        WHERE n <> '' AND position(n IN lower(COALESCE(e.request->>'content', ''))) > 0))
  ORDER BY a."usedAt" DESC, a.id LIMIT 1
$$;

-- Who may make a change active now: the owner or an administrator asking in person, or an
-- agent whose action one of them approved by name. Nobody else: then it is only a proposal.
CREATE OR REPLACE FUNCTION koala_procedure_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  applying TEXT := public.koala_procedure_setting('apply');
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  pending RECORD;
BEGIN
  -- Another person's row outside the asking space, or no one asking: row-level security
  -- answers first, as for every other table.
  IF actor IS NULL OR (COALESCE(NEW."spaceId", OLD."spaceId") IS DISTINCT FROM NULLIF(current_setting('app.space_id', true), '')
    AND COALESCE(NEW."userId", OLD."userId") IS DISTINCT FROM actor) THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- A person removes a procedure themselves; a space or account that goes takes it along.
    -- An agent or a routine removes one only with the named approval of a manager.
    IF OLD.source <> 'user' OR pg_trigger_depth() > 1 OR public.koala_maintenance_login()
      OR public.app_rls_bypass() OR public.koala_practice_person_request() OR applying IS NOT NULL
      OR public.koala_procedure_action_approval(OLD."spaceId", OLD."userId", OLD.id, ARRAY[lower(OLD.name)]) IS NOT NULL THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'koala procedures: a change needs the approval of the owner or an administrator'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.source <> 'user' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.name IS NOT DISTINCT FROM OLD.name
    AND NEW.description IS NOT DISTINCT FROM OLD.description
    AND NEW.content IS NOT DISTINCT FROM OLD.content AND OLD.source = 'user' THEN
    RETURN NEW;
  END IF;
  IF public.koala_maintenance_login() OR public.app_rls_bypass() THEN RETURN NEW; END IF;
  -- A version approved through koala_procedure_decide or koala_procedure_restore.
  IF applying IS NOT NULL THEN
    SELECT v.* INTO pending FROM public.koala_procedure_versions v WHERE v.id = applying;
    IF pending.id IS NOT NULL AND pending."spaceId" = NEW."spaceId"
      AND pending."contentSha256" = public.koala_procedure_sha(NEW.content)
      AND pending.name = NEW.name AND (TG_OP = 'INSERT' OR pending."lineageId" = NEW.id) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF public.koala_approval_person(NEW."spaceId") AND public.koala_space_manager_user(NEW."spaceId", actor) THEN
    RETURN NEW;
  END IF;
  IF NOT public.koala_practice_person_request() AND actor = NEW."userId"
    AND public.koala_procedure_action_approval(NEW."spaceId", NEW."userId", NEW.id,
      ARRAY[lower(NEW.name), lower(CASE WHEN TG_OP = 'UPDATE' THEN OLD.name ELSE NEW.name END)]) IS NOT NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'koala procedures: a change needs the approval of the owner or an administrator'
    USING ERRCODE = '42501';
END $$;
DROP TRIGGER IF EXISTS koala_procedure_guard ON agent_skills;
CREATE TRIGGER koala_procedure_guard BEFORE INSERT OR UPDATE OR DELETE ON agent_skills
  FOR EACH ROW EXECUTE FUNCTION koala_procedure_guard();

-- The text a procedure had before its first version: recorded once as the baseline.
CREATE OR REPLACE FUNCTION koala_procedure_baseline(skill_id TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.koala_procedure_versions (id, "spaceId", "skillId", "lineageId", version,
      "ownerUserId", name, description, content, "contentSha256", change, status, origin)
    SELECT gen_random_uuid()::text, s."spaceId", s.id, s.id, 1, s."userId", left(s.name, 80),
      left(s.description, 2000), s.content, public.koala_procedure_sha(s.content), 'baseline', 'active', 'system'
    FROM public.agent_skills s
    WHERE s.id = skill_id AND s.source = 'user'
      AND NOT EXISTS (SELECT 1 FROM public.koala_procedure_versions v WHERE v."lineageId" = s.id)
$$;

CREATE OR REPLACE FUNCTION koala_procedure_next(lineage TEXT) RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(max(v.version), 0) + 1 FROM public.koala_procedure_versions v WHERE v."lineageId" = lineage
$$;

-- Every change that went through becomes the active version, with the approval that let it.
CREATE OR REPLACE FUNCTION koala_procedure_record() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  applying TEXT := public.koala_procedure_setting('apply');
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  person BOOLEAN;
  row_now RECORD;
  previous TEXT;
  version_id TEXT := gen_random_uuid()::text;
  approval TEXT;
  origin TEXT;
  channel TEXT := COALESCE(public.koala_procedure_setting('channel'), 'app');
BEGIN
  IF TG_OP = 'DELETE' THEN row_now := OLD; ELSE row_now := NEW; END IF;
  IF row_now.source <> 'user' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.name IS NOT DISTINCT FROM OLD.name
    AND NEW.description IS NOT DISTINCT FROM OLD.description
    AND NEW.content IS NOT DISTINCT FROM OLD.content AND OLD.source = 'user' THEN
    RETURN NULL;
  END IF;
  -- An approved proposal or a restored version takes its place in its own line.
  IF applying IS NOT NULL THEN
    IF TG_OP <> 'DELETE' THEN
      UPDATE public.koala_procedure_versions SET status = 'superseded'
        WHERE "lineageId" = NEW.id AND status = 'active' AND id <> applying;
      UPDATE public.koala_procedure_versions SET status = 'active', "skillId" = NEW.id
        WHERE id = applying AND status = 'proposed';
    END IF;
    RETURN NULL;
  END IF;
  -- A space or an account going away takes its procedures with it: nothing to record.
  IF TG_OP = 'DELETE' AND (pg_trigger_depth() > 1
    OR NOT EXISTS (SELECT 1 FROM public.spaces s WHERE s.id = OLD."spaceId")) THEN
    RETURN NULL;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    -- A procedure older than its versions: its text so far is the baseline.
    IF NOT EXISTS (SELECT 1 FROM public.koala_procedure_versions v WHERE v."lineageId" = OLD.id) THEN
      INSERT INTO public.koala_procedure_versions (id, "spaceId", "skillId", "lineageId", version,
          "ownerUserId", name, description, content, "contentSha256", change, status, origin)
        VALUES (gen_random_uuid()::text, OLD."spaceId", OLD.id, OLD.id, 1, OLD."userId", left(OLD.name, 80),
          left(OLD.description, 2000), OLD.content, public.koala_procedure_sha(OLD.content), 'baseline', 'active', 'system');
    END IF;
  END IF;
  SELECT v.id INTO previous FROM public.koala_procedure_versions v
    WHERE v."lineageId" = row_now.id AND v.status = 'active';
  person := public.koala_approval_person(row_now."spaceId");
  IF person THEN
    origin := 'person';
  ELSIF actor IS NOT NULL AND NOT public.app_rls_bypass() AND NOT public.koala_maintenance_login() THEN
    origin := 'agent';
    approval := public.koala_procedure_action_approval(row_now."spaceId", row_now."userId", row_now.id,
      ARRAY[lower(row_now.name), lower(COALESCE(OLD.name, row_now.name))]);
  ELSE
    origin := 'system';
  END IF;
  -- The owner's or administrator's own change is their named approval of that version.
  IF person AND TG_OP <> 'DELETE' AND public.koala_space_manager_user(row_now."spaceId", actor) THEN
    approval := gen_random_uuid()::text;
    INSERT INTO public.koala_approvals (id, "spaceId", "subjectKind", "subjectId", "subjectVersion",
        decision, "approverName", channel)
      VALUES (approval, row_now."spaceId", 'procedure_version', version_id,
        public.koala_procedure_sha(row_now.content), 'approved', '-', channel);
    UPDATE public.koala_approvals SET state = 'used', "usedAt" = CURRENT_TIMESTAMP WHERE id = approval;
  END IF;
  UPDATE public.koala_procedure_versions SET status = 'superseded'
    WHERE "lineageId" = row_now.id AND status = 'active';
  INSERT INTO public.koala_procedure_versions (id, "spaceId", "skillId", "lineageId", version,
      "ownerUserId", name, description, content, "contentSha256", change, status, origin,
      "byUserId", "basedOnId", "approvalId", "decidedByUserId", "decidedAt")
    VALUES (version_id, row_now."spaceId", row_now.id, row_now.id, public.koala_procedure_next(row_now.id),
      row_now."userId", left(row_now.name, 80), left(row_now.description, 2000), row_now.content,
      public.koala_procedure_sha(row_now.content),
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END,
      CASE TG_OP WHEN 'DELETE' THEN 'retired' ELSE 'active' END, origin, actor, previous, approval,
      (SELECT a."approverUserId" FROM public.koala_approvals a WHERE a.id = approval),
      CASE WHEN approval IS NOT NULL THEN CURRENT_TIMESTAMP END);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_procedure_record ON agent_skills;
CREATE TRIGGER koala_procedure_record AFTER INSERT OR UPDATE OR DELETE ON agent_skills
  FOR EACH ROW EXECUTE FUNCTION koala_procedure_record();

-- A proposal: what an agent, a routine, outside content or a person without the role asked
-- for. It changes nothing until the owner or an administrator approves it.
CREATE OR REPLACE FUNCTION koala_procedure_propose(target_space TEXT, target_skill TEXT, owner_user TEXT,
  p_name TEXT, p_description TEXT, p_content TEXT, p_change TEXT, p_bot TEXT, p_run TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  skill_id TEXT;
  skill_owner TEXT;
  proposal TEXT := gen_random_uuid()::text;
  lineage TEXT;
  base TEXT;
BEGIN
  IF target_space IS DISTINCT FROM NULLIF(current_setting('app.space_id', true), '') OR actor IS NULL
    OR p_change NOT IN ('create', 'update', 'delete') OR (p_change <> 'create' AND target_skill IS NULL) THEN
    RAISE EXCEPTION 'koala procedures: not permitted' USING ERRCODE = '42501';
  END IF;
  IF target_skill IS NOT NULL THEN
    SELECT s.id, s."userId" INTO skill_id, skill_owner FROM public.agent_skills s
      WHERE s.id = target_skill AND s."spaceId" = target_space AND s.source = 'user'
        AND (s."userId" = actor OR public.koala_space_manager_user(target_space, actor));
    IF skill_id IS NULL THEN
      RAISE EXCEPTION 'koala procedures: not permitted' USING ERRCODE = '42501';
    END IF;
    PERFORM public.koala_procedure_baseline(skill_id);
    SELECT v.id INTO base FROM public.koala_procedure_versions v
      WHERE v."lineageId" = skill_id AND v.status = 'active';
  END IF;
  lineage := COALESCE(skill_id, proposal);
  INSERT INTO public.koala_procedure_versions (id, "spaceId", "skillId", "lineageId", version,
      "ownerUserId", name, description, content, "contentSha256", change, status, origin,
      "byUserId", "byBotId", "runId", "basedOnId")
    VALUES (proposal, target_space, skill_id, lineage, public.koala_procedure_next(lineage),
      COALESCE(skill_owner, owner_user, actor), left(p_name, 80), left(COALESCE(p_description, ''), 2000),
      p_content, public.koala_procedure_sha(p_content), p_change, 'proposed',
      CASE WHEN public.koala_approval_person(target_space) THEN 'person' ELSE 'agent' END,
      actor, p_bot, p_run, base);
  RETURN proposal;
END $$;

-- The owner or an administrator decides a proposal, in person and by name. An approved one
-- becomes the procedure's active version (or the procedure, or its removal).
CREATE OR REPLACE FUNCTION koala_procedure_decide(target_version TEXT, approve BOOLEAN, p_channel TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  proposal RECORD;
  approval TEXT := gen_random_uuid()::text;
  exists_now BOOLEAN;
BEGIN
  SELECT v.* INTO proposal FROM public.koala_procedure_versions v WHERE v.id = target_version FOR UPDATE;
  IF proposal.id IS NULL OR NOT public.koala_approval_person(proposal."spaceId")
    OR NOT public.koala_space_manager_user(proposal."spaceId", actor) THEN
    RAISE EXCEPTION 'koala procedures: only the owner or an administrator decides' USING ERRCODE = '42501';
  END IF;
  IF proposal.status <> 'proposed' THEN RETURN proposal.status; END IF;
  exists_now := EXISTS (SELECT 1 FROM public.agent_skills s WHERE s.id = proposal."lineageId");
  INSERT INTO public.koala_approvals (id, "spaceId", "subjectKind", "subjectId", "subjectVersion",
      decision, "approverName", channel)
    VALUES (approval, proposal."spaceId", 'procedure_version', proposal.id,
      proposal."contentSha256", CASE WHEN approve THEN 'approved' ELSE 'denied' END, '-', p_channel);
  UPDATE public.koala_procedure_versions SET "approvalId" = approval, "decidedByUserId" = actor,
      "decidedAt" = CURRENT_TIMESTAMP
    WHERE id = proposal.id;
  -- A removal of a procedure already gone, or a change to one that went, has nothing to apply.
  IF NOT approve OR (NOT exists_now AND proposal.change IN ('update', 'delete')) THEN
    UPDATE public.koala_procedure_versions SET status = 'rejected' WHERE id = proposal.id;
    RETURN 'rejected';
  END IF;
  PERFORM set_config('koala.procedure_apply', proposal.id, true);
  IF proposal.change = 'delete' THEN
    UPDATE public.koala_procedure_versions SET status = 'superseded'
      WHERE "lineageId" = proposal."lineageId" AND status = 'active';
    UPDATE public.koala_procedure_versions SET status = 'retired', "skillId" = proposal."lineageId"
      WHERE id = proposal.id;
    DELETE FROM public.agent_skills WHERE id = proposal."lineageId";
  ELSIF NOT exists_now THEN
    INSERT INTO public.agent_skills (id, "spaceId", "userId", name, description, content, source,
        "allSpaces", "createdAt", "updatedAt")
      VALUES (proposal."lineageId", proposal."spaceId", proposal."ownerUserId", proposal.name,
        proposal.description, proposal.content, 'user', false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
  ELSE
    UPDATE public.agent_skills SET name = proposal.name, description = proposal.description,
        content = proposal.content, "updatedAt" = CURRENT_TIMESTAMP
      WHERE id = proposal."lineageId";
  END IF;
  PERFORM set_config('koala.procedure_apply', '', true);
  UPDATE public.koala_approvals SET state = 'used', "usedAt" = CURRENT_TIMESTAMP WHERE id = approval;
  RETURN CASE WHEN proposal.change = 'delete' THEN 'retired' ELSE 'active' END;
END $$;

-- Makes an earlier version active again: a new version with its text, approved by name.
CREATE OR REPLACE FUNCTION koala_procedure_restore(target_version TEXT, p_channel TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  earlier RECORD;
  proposal TEXT := gen_random_uuid()::text;
BEGIN
  SELECT v.* INTO earlier FROM public.koala_procedure_versions v WHERE v.id = target_version;
  IF earlier.id IS NULL OR NOT public.koala_approval_person(earlier."spaceId")
    OR NOT public.koala_space_manager_user(earlier."spaceId", actor)
    OR earlier.status NOT IN ('active', 'superseded') OR earlier.change = 'delete' THEN
    RAISE EXCEPTION 'koala procedures: only the owner or an administrator restores a version' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.koala_procedure_versions (id, "spaceId", "skillId", "lineageId", version,
      "ownerUserId", name, description, content, "contentSha256", change, status, origin, "byUserId", "basedOnId")
    VALUES (proposal, earlier."spaceId", earlier."skillId", earlier."lineageId",
      public.koala_procedure_next(earlier."lineageId"), earlier."ownerUserId", earlier.name,
      earlier.description, earlier.content, earlier."contentSha256",
      CASE WHEN EXISTS (SELECT 1 FROM public.agent_skills s WHERE s.id = earlier."lineageId") THEN 'restore' ELSE 'create' END,
      'proposed', 'person', actor, earlier.id);
  RETURN public.koala_procedure_decide(proposal, true, p_channel);
END $$;

-- History stays as it was written: only a decision moves a proposal, and an active version
-- only ever becomes superseded or retired.
CREATE OR REPLACE FUNCTION koala_procedure_versions_fixed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  movable CONSTANT text[] := ARRAY['status', 'skillId', 'lineageId', 'version', 'approvalId',
    'decidedByUserId', 'decidedAt'];
BEGIN
  IF (to_jsonb(NEW) - movable) IS DISTINCT FROM (to_jsonb(OLD) - movable)
    OR (OLD.status <> 'proposed' AND (NEW."lineageId" IS DISTINCT FROM OLD."lineageId"
      OR NEW.version IS DISTINCT FROM OLD.version OR NEW."approvalId" IS DISTINCT FROM OLD."approvalId"))
    OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (
      (OLD.status = 'proposed' AND NEW.status IN ('active', 'rejected', 'retired'))
      OR (OLD.status = 'active' AND NEW.status IN ('superseded', 'retired')))) THEN
    RAISE EXCEPTION 'koala procedures: a version is written once' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_procedure_versions_fixed ON koala_procedure_versions;
CREATE TRIGGER koala_procedure_versions_fixed BEFORE UPDATE ON koala_procedure_versions
  FOR EACH ROW EXECUTE FUNCTION koala_procedure_versions_fixed();

ALTER TABLE koala_procedure_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_procedures_system ON koala_procedure_versions;
CREATE POLICY koala_procedures_system ON koala_procedure_versions USING ((SELECT app_rls_bypass()));
-- The company's people see who changed which procedure; guests and consultants do not.
DROP POLICY IF EXISTS koala_procedures_read ON koala_procedure_versions;
CREATE POLICY koala_procedures_read ON koala_procedure_versions FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND (koala_practice_insider("spaceId") OR "ownerUserId" = NULLIF(current_setting('app.user_id', true), '')));
DROP POLICY IF EXISTS koala_procedures_write ON koala_procedure_versions;
CREATE POLICY koala_procedures_write ON koala_procedure_versions AS RESTRICTIVE FOR INSERT WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_procedures_update ON koala_procedure_versions;
CREATE POLICY koala_procedures_update ON koala_procedure_versions AS RESTRICTIVE FOR UPDATE USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_procedures_delete ON koala_procedure_versions;
CREATE POLICY koala_procedures_delete ON koala_procedure_versions AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));
-- A version names the run of the agent that proposed it: the fork's barriers apply.
SELECT public.koala_refresh_barriers(ARRAY['koala_procedure_versions']);

REVOKE ALL ON FUNCTION koala_procedure_action_approval(TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_procedure_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_procedure_baseline(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_procedure_next(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_procedure_record() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_procedure_propose(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_procedure_decide(TEXT, BOOLEAN, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_procedure_restore(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_procedure_sha(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_procedure_setting(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_procedure_propose(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_procedure_decide(TEXT, BOOLEAN, TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_procedure_restore(TEXT, TEXT) TO rakazo_app;
COMMIT;
