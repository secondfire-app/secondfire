BEGIN;

CREATE TABLE koala_organization_memory_connections (
  organization_id text PRIMARY KEY REFERENCES "organization"(id) ON DELETE CASCADE,
  provider text NOT NULL,
  base_url text NOT NULL CHECK (base_url LIKE 'https://%'),
  tenant_id uuid NOT NULL UNIQUE,
  secret_id text NOT NULL REFERENCES secrets(id) DEFERRABLE INITIALLY DEFERRED,
  status text NOT NULL CHECK (status IN ('off', 'migrating', 'active', 'migrating_back')),
  settings jsonb NOT NULL DEFAULT '{}',
  revision bigint NOT NULL DEFAULT 0,
  synced_revision bigint NOT NULL DEFAULT -1
);

CREATE TABLE koala_organization_memory_links (
  organization_id text NOT NULL REFERENCES koala_organization_memory_connections(organization_id) ON DELETE CASCADE,
  space_id text NOT NULL DEFAULT '',
  user_id text NOT NULL DEFAULT '',
  kind text NOT NULL,
  remote_id uuid,
  scope_id uuid,
  remote_space_id uuid,
  secret_id text REFERENCES secrets(id) DEFERRABLE INITIALLY DEFERRED,
  synced_role text CHECK (synced_role IN ('manager', 'member', 'guest')),
  pending_sync boolean NOT NULL DEFAULT true,
  PRIMARY KEY (organization_id, space_id, user_id, kind)
);

CREATE POLICY koala_memory_level_blocks_system ON koala_model_level_blocks FOR SELECT
  USING ((SELECT app_rls_bypass()));

ALTER TABLE koala_organization_memory_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_organization_memory_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_memory_connections_system ON koala_organization_memory_connections
  USING ((SELECT app_rls_bypass()));
CREATE POLICY koala_memory_links_system ON koala_organization_memory_links
  USING ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, UPDATE, DELETE ON koala_organization_memory_connections,
  koala_organization_memory_links TO rakazo_app;

CREATE FUNCTION koala_memory_role(space_id text, user_id text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE role WHEN 'owner' THEN 'manager' WHEN 'admin' THEN 'manager' ELSE role END
  FROM (SELECT public.koala_pilot_member_role(space_id, user_id) AS role) AS effective
  WHERE (SELECT public.app_rls_bypass())
$$;
REVOKE ALL ON FUNCTION koala_memory_role(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_memory_role(text, text) TO rakazo_app;

CREATE FUNCTION koala_queue_memory_sync(org text, delay_seconds integer) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF to_regnamespace('graphile_worker') IS NOT NULL THEN
    PERFORM graphile_worker.add_job('koala.memory.sync', json_build_object('organizationId', org),
      run_at => statement_timestamp() + make_interval(secs => delay_seconds),
      job_key => 'org-memory-sync:' || org);
  END IF;
END;
$$;

CREATE FUNCTION koala_mark_memory_pending(org text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.koala_organization_memory_connections SET revision = revision + 1
    WHERE organization_id = org AND status = 'active';
  IF FOUND THEN
    UPDATE public.koala_organization_memory_links SET pending_sync = true
      WHERE organization_id = org AND kind = 'membership' AND NOT pending_sync;
    PERFORM public.koala_queue_memory_sync(org, 30);
    PERFORM pg_notify('rakazo_events', json_build_object('topic', 'koala.memory.sync', 'payload', org)::text);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION koala_mark_memory_pending(text) FROM PUBLIC;

CREATE FUNCTION koala_memory_directory_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  before_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  after_row jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
  org text;
BEGIN
  FOR org IN
    SELECT DISTINCT organization_id FROM (
      SELECT before_row->>'organizationId' AS organization_id
      UNION ALL SELECT after_row->>'organizationId'
      UNION ALL SELECT s."organizationId" FROM public.spaces s
        WHERE TG_TABLE_NAME = 'koala_model_level_blocks'
          AND s.id IN (before_row->>'space_id', after_row->>'space_id')
      UNION ALL SELECT m."organizationId" FROM public.member m
        WHERE TG_TABLE_NAME = 'user' AND m."userId" IN (before_row->>'id', after_row->>'id')
    ) affected WHERE organization_id IS NOT NULL ORDER BY organization_id
  LOOP
    PERFORM public.koala_mark_memory_pending(org);
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE TRIGGER koala_memory_space_members AFTER INSERT OR DELETE OR UPDATE OF role, "spaceId", "userId", "organizationId"
  ON space_members FOR EACH ROW EXECUTE FUNCTION koala_memory_directory_changed();
CREATE TRIGGER koala_memory_organization_members AFTER INSERT OR DELETE OR UPDATE OF role, "userId", "organizationId"
  ON member FOR EACH ROW EXECUTE FUNCTION koala_memory_directory_changed();
CREATE TRIGGER koala_memory_spaces AFTER INSERT OR DELETE OR UPDATE OF "pausedAt", "deletingAt", "isDefault", "organizationId"
  ON spaces FOR EACH ROW EXECUTE FUNCTION koala_memory_directory_changed();
CREATE TRIGGER koala_memory_users AFTER UPDATE OF "deactivatedAt"
  ON "user" FOR EACH ROW WHEN (OLD."deactivatedAt" IS DISTINCT FROM NEW."deactivatedAt")
  EXECUTE FUNCTION koala_memory_directory_changed();
CREATE TRIGGER koala_memory_level_blocks AFTER INSERT OR UPDATE OR DELETE
  ON koala_model_level_blocks FOR EACH ROW EXECUTE FUNCTION koala_memory_directory_changed();

COMMIT;
