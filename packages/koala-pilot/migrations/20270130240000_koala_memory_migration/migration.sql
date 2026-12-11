BEGIN;

-- One move of an organization's memory between Base and Arkbrain, with its progress and the
-- documents an administrator must review before it can be started again.
CREATE TABLE koala_organization_memory_migrations (
  organization_id text PRIMARY KEY REFERENCES koala_organization_memory_connections (organization_id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('to_arkbrain', 'to_base')),
  migration_id uuid NOT NULL,
  phase text NOT NULL CHECK (phase IN ('running', 'stopped', 'done')),
  stop_reason text,
  cleared boolean NOT NULL DEFAULT false,
  documents_total integer NOT NULL DEFAULT 0 CHECK (documents_total >= 0),
  documents_done integer NOT NULL DEFAULT 0 CHECK (documents_done >= 0),
  review jsonb NOT NULL DEFAULT '[]',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Encrypted copies of migrated memory. The key is a secret; the ciphertext and its SHA-256 stay here.
CREATE TABLE koala_organization_memory_archives (
  id uuid PRIMARY KEY,
  organization_id text NOT NULL REFERENCES organization (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('migration', 'return')),
  secret_id text NOT NULL REFERENCES secrets (id) DEFERRABLE INITIALLY DEFERRED,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  ciphertext bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  restored_at timestamptz
);
CREATE INDEX koala_organization_memory_archives_org
  ON koala_organization_memory_archives (organization_id, created_at DESC);

ALTER TABLE koala_organization_memory_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_organization_memory_archives ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_memory_migrations_system ON koala_organization_memory_migrations
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
CREATE POLICY koala_memory_archives_system ON koala_organization_memory_archives
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, UPDATE, DELETE ON koala_organization_memory_migrations TO rakazo_app;
GRANT SELECT, INSERT, UPDATE ON koala_organization_memory_archives TO rakazo_app;

-- The migration and the return copy pilot memory as the system, outside a member's session.
CREATE POLICY koala_memory_entries_system ON koala_pilot_memory_entries
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
CREATE POLICY koala_memory_revisions_system ON koala_pilot_memory_revisions
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
CREATE POLICY koala_memory_receipts_system ON koala_pilot_memory_receipts FOR UPDATE
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));

-- Serializes the organization memory switch with every local memory write.
CREATE FUNCTION koala_memory_switch_lock(org text, exclusive boolean) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF exclusive THEN
    PERFORM pg_advisory_xact_lock(hashtext('koala-memory-switch'), hashtext(org));
  ELSE
    PERFORM pg_advisory_xact_lock_shared(hashtext('koala-memory-switch'), hashtext(org));
  END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION koala_memory_switch_lock(text, boolean) TO rakazo_app;

-- Base memory is written only while the organization memory is off, or by the return to Base.
CREATE FUNCTION koala_guard_base_memory_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  target_space text;
  org text;
  current_status text;
BEGIN
  target_space := CASE TG_TABLE_NAME
    WHEN 'memory_revisions' THEN
      (SELECT d."spaceId" FROM public.memory_documents d WHERE d.id = (to_jsonb(NEW)->>'documentId'))
    WHEN 'member_memory_revisions' THEN
      (SELECT d."spaceId" FROM public.member_memory_documents d WHERE d.id = (to_jsonb(NEW)->>'documentId'))
    WHEN 'koala_pilot_memory_revisions' THEN
      (SELECT e.space_id FROM public.koala_pilot_memory_entries e WHERE e.id = (to_jsonb(NEW)->>'entry_id')::uuid)
    WHEN 'koala_pilot_memory_entries' THEN to_jsonb(NEW)->>'space_id'
    ELSE to_jsonb(NEW)->>'spaceId'
  END;
  SELECT s."organizationId" INTO org FROM public.spaces s WHERE s.id = target_space;
  IF org IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM public.koala_memory_switch_lock(org, false);
  SELECT c.status INTO current_status FROM public.koala_organization_memory_connections c
    WHERE c.organization_id = org;
  IF current_status IS NULL OR current_status = 'off'
    OR (current_status = 'migrating_back' AND current_setting('koala.memory_restore', true) = org) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Organization memory is kept in Arkbrain' USING ERRCODE = 'P0001',
    HINT = 'koala_memory_in_arkbrain';
END;
$$;

CREATE TRIGGER koala_guard_base_memory BEFORE INSERT OR UPDATE OF content ON memory_documents
  FOR EACH ROW EXECUTE FUNCTION koala_guard_base_memory_write();
CREATE TRIGGER koala_guard_base_memory BEFORE INSERT ON memory_revisions
  FOR EACH ROW EXECUTE FUNCTION koala_guard_base_memory_write();
CREATE TRIGGER koala_guard_base_memory BEFORE INSERT OR UPDATE OF content ON member_memory_documents
  FOR EACH ROW EXECUTE FUNCTION koala_guard_base_memory_write();
CREATE TRIGGER koala_guard_base_memory BEFORE INSERT ON member_memory_revisions
  FOR EACH ROW EXECUTE FUNCTION koala_guard_base_memory_write();
CREATE TRIGGER koala_guard_base_memory BEFORE INSERT OR UPDATE OF content, status ON memory_suggestions
  FOR EACH ROW EXECUTE FUNCTION koala_guard_base_memory_write();
CREATE TRIGGER koala_guard_base_memory BEFORE INSERT ON koala_pilot_memory_entries
  FOR EACH ROW EXECUTE FUNCTION koala_guard_base_memory_write();
CREATE TRIGGER koala_guard_base_memory BEFORE INSERT ON koala_pilot_memory_revisions
  FOR EACH ROW EXECUTE FUNCTION koala_guard_base_memory_write();

COMMIT;
