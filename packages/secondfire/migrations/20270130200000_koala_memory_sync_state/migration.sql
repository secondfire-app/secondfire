BEGIN;

ALTER TABLE koala_organization_memory_connections ADD COLUMN retry_after timestamptz;
ALTER TABLE koala_organization_memory_links
  ADD COLUMN applied_state jsonb,
  ADD COLUMN access_revision bigint NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION koala_queue_memory_sync(org text, delay_seconds integer) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF to_regnamespace('graphile_worker') IS NOT NULL THEN
    PERFORM graphile_worker.add_job('koala.memory.sync', json_build_object('organizationId', org),
      run_at => greatest(statement_timestamp() + make_interval(secs => delay_seconds),
        (SELECT retry_after FROM public.koala_organization_memory_connections WHERE organization_id = org)),
      job_key => 'org-memory-sync:' || org);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION koala_memory_directory_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  before_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  after_row jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
  target record;
  next_revision bigint;
BEGIN
  FOR target IN
    WITH rows AS (SELECT before_row AS data UNION SELECT after_row)
    SELECT DISTINCT org, space_id, user_id FROM (
      SELECT data->>'organizationId' AS org,
        CASE WHEN TG_TABLE_NAME = 'spaces' THEN data->>'id' ELSE data->>'spaceId' END AS space_id,
        data->>'userId' AS user_id
      FROM rows WHERE TG_TABLE_NAME IN ('spaces', 'space_members', 'member')
      UNION ALL
      SELECT s."organizationId", s.id, NULL FROM rows
      JOIN public.spaces s ON s.id = data->>'space_id'
      WHERE TG_TABLE_NAME = 'koala_model_level_blocks'
      UNION ALL
      SELECT m."organizationId", NULL, m."userId" FROM rows
      JOIN public.member m ON m."userId" = data->>'id'
      WHERE TG_TABLE_NAME = 'user'
    ) affected WHERE org IS NOT NULL ORDER BY org, space_id, user_id
  LOOP
    UPDATE public.koala_organization_memory_connections SET revision = revision + 1
      WHERE organization_id = target.org AND status = 'active' RETURNING revision INTO next_revision;
    IF FOUND THEN
      UPDATE public.koala_organization_memory_links SET pending_sync = true, access_revision = next_revision
        WHERE organization_id = target.org AND kind = 'membership'
          AND (target.space_id IS NULL OR space_id = target.space_id)
          AND (target.user_id IS NULL OR user_id = target.user_id);
      PERFORM public.koala_queue_memory_sync(target.org, 30);
      PERFORM pg_notify('rakazo_events',
        json_build_object('topic', 'koala.memory.sync', 'payload', target.org)::text);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

-- Reconcile existing directories once, including retiring keys with higher clearance.
SELECT koala_mark_memory_pending(organization_id)
FROM koala_organization_memory_connections WHERE status = 'active';

COMMIT;
