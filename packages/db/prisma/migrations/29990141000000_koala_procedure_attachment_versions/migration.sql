-- Koala, decisione del 2 dicembre. Only organization-owned handmade skills version
-- their reference files together with the text. Earlier signed records stay immutable.
BEGIN;
LOCK TABLE agent_skills, koala_procedure_versions IN SHARE ROW EXCLUSIVE MODE;
DROP TRIGGER koala_shared_procedure_files_read_only ON agent_skills;
DROP FUNCTION koala_shared_procedure_files_read_only();
ALTER TABLE koala_procedure_versions ADD COLUMN files JSONB
  CHECK (files IS NULL OR ("organizationId" IS NOT NULL AND jsonb_typeof(files) = 'object'));

CREATE FUNCTION koala_procedure_snapshot_sha(body TEXT, attachments JSONB) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_procedure_sha(CASE WHEN attachments IS NULL THEN body
    ELSE jsonb_build_array(body, attachments)::text END)
$$;

CREATE OR REPLACE FUNCTION koala_procedure_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  applying TEXT := public.koala_procedure_setting('apply');
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  organization TEXT := COALESCE(NEW."organizationId", OLD."organizationId");
  pending RECORD;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.source = 'user' AND OLD."organizationId" IS NOT NULL
    AND (NEW.source IS DISTINCT FROM OLD.source OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId") THEN
    RAISE EXCEPTION 'Una competenza condivisa conserva il suo proprietario e la sua origine.' USING ERRCODE = '42501';
  END IF;
  IF organization IS NOT NULL THEN
    -- No one asking, or a shared procedure of another organization: row-level security
    -- answers first, as for every other table.
    IF actor IS NULL OR organization IS DISTINCT FROM
      public.koala_procedure_space_organization(NULLIF(current_setting('app.space_id', true), '')) THEN
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' THEN
      -- An organization that goes takes its procedures along.
      IF OLD.source <> 'user' OR pg_trigger_depth() > 1 OR public.koala_maintenance_login()
        OR public.app_rls_bypass() OR applying IS NOT NULL
        OR public.koala_procedure_organization_manager(organization) THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'koala procedures: a change needs the approval of the owner or an administrator'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.source <> 'user' THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND NEW.name IS NOT DISTINCT FROM OLD.name
      AND NEW.description IS NOT DISTINCT FROM OLD.description
      AND NEW.content IS NOT DISTINCT FROM OLD.content AND OLD.source = 'user'
      AND NEW."organizationId" IS NOT DISTINCT FROM OLD."organizationId"
      AND COALESCE(NEW.files, '{}'::jsonb) = COALESCE(OLD.files, '{}'::jsonb) THEN
      RETURN NEW;
    END IF;
    IF public.koala_maintenance_login() OR public.app_rls_bypass() THEN RETURN NEW; END IF;
    -- A version approved through koala_procedure_decide or koala_procedure_restore.
    IF applying IS NOT NULL THEN
      SELECT v.* INTO pending FROM public.koala_procedure_versions v WHERE v.id = applying;
      IF pending.id IS NOT NULL AND pending."organizationId" = NEW."organizationId"
        AND pending.files = COALESCE(NEW.files, '{}'::jsonb)
        AND pending.description = NEW.description
        AND pending."contentSha256" = public.koala_procedure_snapshot_sha(NEW.content, pending.files)
        AND pending.name = NEW.name AND (TG_OP = 'INSERT' OR pending."lineageId" = NEW.id) THEN
        RETURN NEW;
      END IF;
    END IF;
    -- An owner or administrator of the organization, asking in person: their change is
    -- their approval.
    IF public.koala_procedure_organization_manager(organization) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'koala procedures: a change needs the approval of the owner or an administrator'
      USING ERRCODE = '42501';
  END IF;

  -- A procedure of a space: unchanged from 29990122050000.
  -- Another person's row outside the asking space, or no one asking: row-level security
  -- answers first, as for every other table.
  IF actor IS NULL OR (COALESCE(NEW."spaceId", OLD."spaceId") IS DISTINCT FROM NULLIF(current_setting('app.space_id', true), '')
    AND COALESCE(NEW."userId", OLD."userId") IS DISTINCT FROM actor) THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- A person removes a procedure themselves; a space or account that goes takes it along.
    -- An agent or a routine only proposes a removal.
    IF OLD.source <> 'user' OR pg_trigger_depth() > 1 OR public.koala_maintenance_login()
      OR public.app_rls_bypass() OR public.koala_practice_person_request() OR applying IS NOT NULL THEN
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
  -- The owner or an administrator, asking in person: their change is their approval.
  IF public.koala_approval_person(NEW."spaceId") AND public.koala_space_manager_user(NEW."spaceId", actor) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'koala procedures: a change needs the approval of the owner or an administrator'
    USING ERRCODE = '42501';
END $$;

-- The text a procedure had before its first version: recorded once as the baseline.
CREATE OR REPLACE FUNCTION koala_procedure_baseline(skill_id TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.koala_procedure_versions (id, "spaceId", "organizationId", "skillId", "lineageId",
      version, "ownerUserId", name, description, content, files, "contentSha256", change, status, origin)
    SELECT gen_random_uuid()::text, s."spaceId", s."organizationId", s.id, s.id, 1, s."userId",
      left(s.name, 80), left(s.description, 2000), s.content, CASE WHEN s."organizationId" IS NOT NULL THEN COALESCE(s.files, '{}'::jsonb) END,
      public.koala_procedure_snapshot_sha(s.content, CASE WHEN s."organizationId" IS NOT NULL THEN COALESCE(s.files, '{}'::jsonb) END),
      'baseline', 'active', 'system'
    FROM public.agent_skills s
    WHERE s.id = skill_id AND s.source = 'user'
      AND NOT EXISTS (SELECT 1 FROM public.koala_procedure_versions v WHERE v."lineageId" = s.id)
$$;

-- Every change that went through becomes the active version, with the approval that let it.
-- A shared procedure's versions belong to the organization; the approval of an owner or
-- administrator is recorded in the space they asked from.
CREATE OR REPLACE FUNCTION koala_procedure_record() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  applying TEXT := public.koala_procedure_setting('apply');
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  asking_space TEXT := NULLIF(current_setting('app.space_id', true), '');
  person BOOLEAN;
  manager BOOLEAN;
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
    AND NEW.content IS NOT DISTINCT FROM OLD.content AND OLD.source = 'user'
    AND NEW."organizationId" IS NOT DISTINCT FROM OLD."organizationId"
    AND (NEW."organizationId" IS NULL OR COALESCE(NEW.files, '{}'::jsonb) = COALESCE(OLD.files, '{}'::jsonb)) THEN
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
  -- A space, an account or an organization going away takes its procedures with it: nothing
  -- to record.
  IF TG_OP = 'DELETE' AND (pg_trigger_depth() > 1
    OR (OLD."organizationId" IS NULL AND NOT EXISTS (SELECT 1 FROM public.spaces s WHERE s.id = OLD."spaceId"))
    OR (OLD."organizationId" IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public."organization" o WHERE o.id = OLD."organizationId"))) THEN
    RETURN NULL;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    -- A procedure older than its versions: its text so far is the baseline.
    IF NOT EXISTS (SELECT 1 FROM public.koala_procedure_versions v WHERE v."lineageId" = OLD.id) THEN
      INSERT INTO public.koala_procedure_versions (id, "spaceId", "organizationId", "skillId", "lineageId",
          version, "ownerUserId", name, description, content, files, "contentSha256", change, status, origin)
        VALUES (gen_random_uuid()::text, OLD."spaceId", OLD."organizationId", OLD.id, OLD.id, 1, OLD."userId",
          left(OLD.name, 80), left(OLD.description, 2000), OLD.content, CASE WHEN OLD."organizationId" IS NOT NULL THEN COALESCE(OLD.files, '{}'::jsonb) END,
      public.koala_procedure_snapshot_sha(OLD.content, CASE WHEN OLD."organizationId" IS NOT NULL THEN COALESCE(OLD.files, '{}'::jsonb) END),
          'baseline', 'active', 'system');
    END IF;
  END IF;
  SELECT v.id INTO previous FROM public.koala_procedure_versions v
    WHERE v."lineageId" = row_now.id AND v.status = 'active';
  IF row_now."organizationId" IS NOT NULL THEN
    person := public.koala_approval_person(asking_space);
    manager := public.koala_procedure_organization_manager(row_now."organizationId");
  ELSE
    person := public.koala_approval_person(row_now."spaceId");
    manager := person AND public.koala_space_manager_user(row_now."spaceId", actor);
  END IF;
  IF person THEN
    origin := 'person';
  ELSIF actor IS NOT NULL AND NOT public.app_rls_bypass() AND NOT public.koala_maintenance_login() THEN
    origin := 'agent';
    IF row_now."organizationId" IS NULL THEN
      approval := public.koala_procedure_action_approval(row_now."spaceId", row_now."userId", row_now.id,
        ARRAY[lower(row_now.name), lower(COALESCE(OLD.name, row_now.name))]);
    END IF;
  ELSE
    origin := 'system';
  END IF;
  -- The owner's or administrator's own change is their named approval of that version.
  IF manager AND TG_OP <> 'DELETE' THEN
    approval := gen_random_uuid()::text;
    INSERT INTO public.koala_approvals (id, "spaceId", "subjectKind", "subjectId", "subjectVersion",
        decision, "approverName", channel)
      VALUES (approval, COALESCE(row_now."spaceId", asking_space), 'procedure_version', version_id,
        public.koala_procedure_snapshot_sha(row_now.content,
          CASE WHEN row_now."organizationId" IS NOT NULL THEN COALESCE(row_now.files, '{}'::jsonb) END), 'approved', '-', channel);
    UPDATE public.koala_approvals SET state = 'used', "usedAt" = CURRENT_TIMESTAMP WHERE id = approval;
  END IF;
  UPDATE public.koala_procedure_versions SET status = 'superseded'
    WHERE "lineageId" = row_now.id AND status = 'active';
  INSERT INTO public.koala_procedure_versions (id, "spaceId", "organizationId", "skillId", "lineageId",
      version, "ownerUserId", name, description, content, files, "contentSha256", change, status, origin,
      "byUserId", "basedOnId", "approvalId", "decidedByUserId", "decidedAt")
    VALUES (version_id, row_now."spaceId", row_now."organizationId", row_now.id, row_now.id,
      public.koala_procedure_next(row_now.id), row_now."userId", left(row_now.name, 80),
      left(row_now.description, 2000), row_now.content, CASE WHEN row_now."organizationId" IS NOT NULL THEN COALESCE(row_now.files, '{}'::jsonb) END,
      public.koala_procedure_snapshot_sha(row_now.content, CASE WHEN row_now."organizationId" IS NOT NULL THEN COALESCE(row_now.files, '{}'::jsonb) END),
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END,
      CASE TG_OP WHEN 'DELETE' THEN 'retired' ELSE 'active' END, origin, actor, previous, approval,
      (SELECT a."approverUserId" FROM public.koala_approvals a WHERE a.id = approval),
      CASE WHEN approval IS NOT NULL THEN CURRENT_TIMESTAMP END);
  RETURN NULL;
END $$;

-- A proposal: what an agent, a routine, outside content or a person without the role asked
-- for. It changes nothing until an owner or administrator approves it. A proposal about a
-- shared procedure (p_organization for a new one, or the procedure named) belongs to the
-- organization of the asking space; any of its people who sees the procedure may propose.
CREATE OR REPLACE FUNCTION koala_procedure_propose(target_space TEXT, target_skill TEXT, owner_user TEXT,
  p_name TEXT, p_description TEXT, p_content TEXT, p_change TEXT, p_bot TEXT, p_run TEXT,
  p_organization BOOLEAN, p_files JSONB)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  space_organization TEXT := public.koala_procedure_space_organization(target_space);
  organization TEXT;
  skill_id TEXT;
  skill_owner TEXT;
  proposal TEXT := gen_random_uuid()::text;
  lineage TEXT;
  base TEXT;
  snapshot JSONB;
BEGIN
  IF target_space IS DISTINCT FROM NULLIF(current_setting('app.space_id', true), '') OR actor IS NULL
    OR p_change NOT IN ('create', 'update', 'delete') OR (p_change <> 'create' AND target_skill IS NULL)
    OR (p_change = 'create' AND target_skill IS NOT NULL) THEN
    RAISE EXCEPTION 'koala procedures: not permitted' USING ERRCODE = '42501';
  END IF;
  IF target_skill IS NOT NULL THEN
    SELECT s.id, s."userId", s."organizationId", s.files INTO skill_id, skill_owner, organization, snapshot
      FROM public.agent_skills s
      WHERE s.id = target_skill AND s.source = 'user'
        AND ((s."organizationId" IS NULL AND s."spaceId" = target_space
            AND (s."userId" = actor OR public.koala_space_manager_user(target_space, actor)))
          OR (s."organizationId" IS NOT NULL AND s."organizationId" = space_organization
            AND public.app_organization_item(s."organizationId"))) FOR UPDATE;
    IF skill_id IS NULL THEN
      RAISE EXCEPTION 'koala procedures: not permitted' USING ERRCODE = '42501';
    END IF;
    PERFORM public.koala_procedure_baseline(skill_id);
    SELECT v.id INTO base FROM public.koala_procedure_versions v
      WHERE v."lineageId" = skill_id AND v.status = 'active';
  ELSIF COALESCE(p_organization, false) THEN
    IF space_organization IS NULL OR NOT public.app_organization_item(space_organization) THEN
      RAISE EXCEPTION 'koala procedures: not permitted' USING ERRCODE = '42501';
    END IF;
    organization := space_organization;
  END IF;
  IF organization IS NULL AND p_files IS NOT NULL THEN
    RAISE EXCEPTION 'koala procedures: attachments require a shared procedure' USING ERRCODE = '22023';
  END IF;
  snapshot := CASE WHEN organization IS NOT NULL THEN COALESCE(p_files, snapshot, '{}'::jsonb) END;
  lineage := COALESCE(skill_id, proposal);
  INSERT INTO public.koala_procedure_versions (id, "spaceId", "organizationId", "skillId", "lineageId",
      version, "ownerUserId", name, description, content, files, "contentSha256", change, status, origin,
      "byUserId", "byBotId", "runId", "basedOnId")
    VALUES (proposal, CASE WHEN organization IS NULL THEN target_space END, organization, skill_id,
      lineage, public.koala_procedure_next(lineage),
      CASE WHEN organization IS NULL THEN COALESCE(skill_owner, owner_user, actor) END,
      left(p_name, 80), left(COALESCE(p_description, ''), 2000),
      p_content, snapshot, public.koala_procedure_snapshot_sha(p_content, snapshot), p_change, 'proposed',
      CASE WHEN public.koala_approval_person(target_space) THEN 'person' ELSE 'agent' END,
      actor, p_bot, p_run, base);
  RETURN proposal;
END $$;

-- Existing callers changing only the text inherit the current attachment snapshot.
CREATE OR REPLACE FUNCTION koala_procedure_propose(target_space TEXT, target_skill TEXT, owner_user TEXT,
  p_name TEXT, p_description TEXT, p_content TEXT, p_change TEXT, p_bot TEXT, p_run TEXT,
  p_organization BOOLEAN)
RETURNS TEXT LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_procedure_propose(target_space, target_skill, owner_user, p_name, p_description,
    p_content, p_change, p_bot, p_run, p_organization, NULL::jsonb)
$$;

-- An owner or administrator decides a proposal, in person and by name: of the space for a
-- procedure of a space, of the organization for a shared one. An approved proposal becomes the
-- procedure's active version (or the procedure, or its removal).
CREATE OR REPLACE FUNCTION koala_procedure_decide(target_version TEXT, approve BOOLEAN, p_channel TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  proposal RECORD;
  approval TEXT := gen_random_uuid()::text;
  approval_space TEXT;
  exists_now BOOLEAN;
  latest TEXT;
BEGIN
  SELECT v.* INTO proposal FROM public.koala_procedure_versions v WHERE v.id = target_version FOR UPDATE;
  IF proposal.id IS NULL OR (proposal."organizationId" IS NULL AND (NOT public.koala_approval_person(proposal."spaceId")
      OR NOT public.koala_space_manager_user(proposal."spaceId", actor)))
    OR (proposal."organizationId" IS NOT NULL
      AND NOT public.koala_procedure_organization_manager(proposal."organizationId")) THEN
    RAISE EXCEPTION 'koala procedures: only the owner or an administrator decides' USING ERRCODE = '42501';
  END IF;
  IF proposal.status <> 'proposed' THEN RETURN proposal.status; END IF;
  approval_space := COALESCE(proposal."spaceId", NULLIF(current_setting('app.space_id', true), ''));
  PERFORM 1 FROM public.agent_skills s WHERE s.id = proposal."lineageId" FOR UPDATE;
  exists_now := FOUND;
  IF approve AND proposal."organizationId" IS NOT NULL THEN
    IF proposal.files IS NULL THEN
      RAISE EXCEPTION 'La proposta precede la cronologia degli allegati. Presenta una nuova versione.' USING ERRCODE = '40001';
    END IF;
    IF proposal.change IN ('update', 'delete') AND exists_now THEN
      SELECT id INTO latest FROM public.koala_procedure_versions
        WHERE "lineageId" = proposal."lineageId" AND status = 'active';
      IF latest IS DISTINCT FROM proposal."basedOnId" THEN
        RAISE EXCEPTION 'La procedura è cambiata. Controlla testo e allegati e ripresenta la proposta.' USING ERRCODE = '40001';
      END IF;
    END IF;
  END IF;
  INSERT INTO public.koala_approvals (id, "spaceId", "subjectKind", "subjectId", "subjectVersion",
      decision, "approverName", channel)
    VALUES (approval, approval_space, 'procedure_version', proposal.id,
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
    INSERT INTO public.agent_skills (id, "spaceId", "userId", "organizationId", name, description,
        content, files, source, "allSpaces", "createdAt", "updatedAt")
      VALUES (proposal."lineageId", proposal."spaceId", proposal."ownerUserId", proposal."organizationId",
        proposal.name, proposal.description, proposal.content, proposal.files, 'user', false, CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP);
  ELSE
    UPDATE public.agent_skills SET name = proposal.name, description = proposal.description,
        content = proposal.content, files = CASE WHEN proposal."organizationId" IS NULL THEN files ELSE proposal.files END, "updatedAt" = CURRENT_TIMESTAMP
      WHERE id = proposal."lineageId";
  END IF;
  PERFORM set_config('koala.procedure_apply', '', true);
  UPDATE public.koala_approvals SET state = 'used', "usedAt" = CURRENT_TIMESTAMP WHERE id = approval;
  RETURN CASE WHEN proposal.change = 'delete' THEN 'retired' ELSE 'active' END;
END $$;

-- Makes an earlier version active again: a new version with its text, approved by name by an
-- owner or administrator of its space, or of the organization for a shared procedure.
CREATE OR REPLACE FUNCTION koala_procedure_restore(target_version TEXT, p_channel TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  earlier RECORD;
  proposal TEXT := gen_random_uuid()::text;
BEGIN
  SELECT v.* INTO earlier FROM public.koala_procedure_versions v WHERE v.id = target_version;
  IF earlier."organizationId" IS NOT NULL AND earlier.files IS NULL
    AND public.koala_procedure_organization_manager(earlier."organizationId") THEN
    RAISE EXCEPTION 'Per questa versione storica gli allegati non sono documentati.' USING ERRCODE = '22023';
  END IF;
  IF earlier.id IS NULL
    OR (earlier."organizationId" IS NULL AND (NOT public.koala_approval_person(earlier."spaceId")
      OR NOT public.koala_space_manager_user(earlier."spaceId", actor)))
    OR (earlier."organizationId" IS NOT NULL
      AND NOT public.koala_procedure_organization_manager(earlier."organizationId"))
    OR earlier.status NOT IN ('active', 'superseded') OR earlier.change = 'delete' THEN
    RAISE EXCEPTION 'koala procedures: only the owner or an administrator restores a version' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.koala_procedure_versions (id, "spaceId", "organizationId", "skillId", "lineageId",
      version, "ownerUserId", name, description, content, files, "contentSha256", change, status, origin,
      "byUserId", "basedOnId")
    VALUES (proposal, earlier."spaceId", earlier."organizationId", earlier."skillId", earlier."lineageId",
      public.koala_procedure_next(earlier."lineageId"), earlier."ownerUserId", earlier.name,
      earlier.description, earlier.content, earlier.files, earlier."contentSha256",
      CASE WHEN EXISTS (SELECT 1 FROM public.agent_skills s WHERE s.id = earlier."lineageId") THEN 'restore' ELSE 'create' END,
      'proposed', 'person', actor, earlier.id);
  RETURN public.koala_procedure_decide(proposal, true, p_channel);
END $$;

-- First verifiable snapshot of previously installed shared files. The preceding text-only
-- versions keep their signatures and dates. Never infer their historical attachments.
WITH previous AS (
  UPDATE koala_procedure_versions SET status = 'superseded'
  WHERE "organizationId" IS NOT NULL AND status = 'active'
  RETURNING id, "lineageId"
)
INSERT INTO koala_procedure_versions (id, "organizationId", "skillId", "lineageId", version,
    name, description, content, files, "contentSha256", change, status, origin, "basedOnId",
    "approvedAtInstallation", "decidedAt")
SELECT gen_random_uuid()::text, s."organizationId", s.id, s.id, public.koala_procedure_next(s.id),
  left(s.name, 80), left(s.description, 2000), s.content, COALESCE(s.files, '{}'::jsonb),
  public.koala_procedure_snapshot_sha(s.content, COALESCE(s.files, '{}'::jsonb)),
  'baseline', 'active', 'system', p.id, true, CURRENT_TIMESTAMP
FROM agent_skills s LEFT JOIN previous p ON p."lineageId" = s.id
WHERE s."organizationId" IS NOT NULL AND s.source = 'user';

REVOKE ALL ON FUNCTION koala_procedure_propose(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,BOOLEAN,JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_procedure_propose(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,BOOLEAN,JSONB) TO rakazo_app;
COMMIT;
