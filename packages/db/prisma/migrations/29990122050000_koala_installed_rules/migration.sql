-- Koala fork, memoria fase 5, decisione di chi guida (19/11): what already exists stays active.
-- Every procedure (agent skill written by a person) that exists when this migration runs is
-- approved «all'installazione»: its text becomes version 1, active, and the event log says so.
-- The checks of «Correggi e ricorda» that exist stay as they are, active, with the same note in
-- the event log. From now on a change by the owner or an administrator is approved by
-- themselves; a person without the role, an agent or outside content only proposes.
-- Writes only new rows (versions and events), read from existing ones; no existing row changes.
BEGIN;

ALTER TABLE koala_procedure_versions ADD COLUMN IF NOT EXISTS "approvedAtInstallation" BOOLEAN NOT NULL DEFAULT false;

-- Version 1 of every procedure of today, approved at installation.
INSERT INTO koala_procedure_versions (id, "spaceId", "skillId", "lineageId", version, "ownerUserId",
    name, description, content, "contentSha256", change, status, origin, "decidedAt", "approvedAtInstallation")
  SELECT gen_random_uuid()::text, s."spaceId", s.id, s.id, 1, s."userId", left(s.name, 80),
    left(s.description, 2000), s.content, koala_procedure_sha(s.content), 'baseline', 'active', 'system',
    CURRENT_TIMESTAMP, true
  FROM agent_skills s
  WHERE s.source = 'user'
    AND NOT EXISTS (SELECT 1 FROM koala_procedure_versions v WHERE v."lineageId" = s.id);

INSERT INTO koala_work_events (id, "spaceId", category, event, "subjectKind", "subjectId", "actorKind", detail)
  SELECT gen_random_uuid()::text, v."spaceId", 'approval', 'approval.installation', 'procedure', v."lineageId",
    'system', 'migration-29990122050000'
  FROM koala_procedure_versions v WHERE v."approvedAtInstallation";
INSERT INTO koala_work_events (id, "spaceId", category, event, "subjectKind", "subjectId", "actorKind", detail)
  SELECT gen_random_uuid()::text, c."spaceId", 'approval', 'approval.installation', 'check', c.id,
    'system', 'migration-29990122050000'
  FROM koala_checks c WHERE c.active;

-- A procedure created later and changed before its own version: the same baseline, not at
-- installation. Unchanged from before.
-- Agents propose: no named approval of an action makes an agent's change active any more.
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

COMMIT;
