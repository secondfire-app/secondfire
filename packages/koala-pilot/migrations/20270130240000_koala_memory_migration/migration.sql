BEGIN;

-- One move of an organization's memory between Base and Arkbrain, with its progress and the
-- documents an administrator must review before it can be started again.
CREATE TABLE koala_organization_memory_migrations (
  organization_id text PRIMARY KEY REFERENCES koala_organization_memory_connections (organization_id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('to_arkbrain', 'to_base')),
  migration_id uuid NOT NULL,
  phase text NOT NULL CHECK (phase IN ('running', 'stopped', 'done')),
  stop_reason text,
  -- The tenant was found empty before this move wrote anything; a resumed or retried attempt replays its keys.
  tenant_checked boolean NOT NULL DEFAULT false,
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

-- Base memory is written only while the organization memory is off, or by the move itself: the
-- transaction that holds the switch lock exclusively and names the organization in koala.memory_move.
-- A delete cascading from a space, bot or person removed as a whole is not a memory write.
CREATE FUNCTION koala_guard_base_memory_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  rows jsonb[];
  item jsonb;
  target_space text;
  org text;
  current_status text;
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  rows := CASE TG_OP
    WHEN 'INSERT' THEN ARRAY[to_jsonb(NEW)]
    WHEN 'DELETE' THEN ARRAY[to_jsonb(OLD)]
    ELSE ARRAY[to_jsonb(OLD), to_jsonb(NEW)]
  END;
  FOREACH item IN ARRAY rows LOOP
    target_space := CASE TG_TABLE_NAME
      WHEN 'memory_revisions' THEN
        (SELECT d."spaceId" FROM public.memory_documents d WHERE d.id = item->>'documentId')
      WHEN 'member_memory_revisions' THEN
        (SELECT d."spaceId" FROM public.member_memory_documents d WHERE d.id = item->>'documentId')
      WHEN 'koala_pilot_memory_revisions' THEN
        (SELECT e.space_id FROM public.koala_pilot_memory_entries e WHERE e.id = (item->>'entry_id')::uuid)
      WHEN 'koala_pilot_memory_entries' THEN item->>'space_id'
      ELSE item->>'spaceId'
    END;
    SELECT s."organizationId" INTO org FROM public.spaces s WHERE s.id = target_space;
    CONTINUE WHEN org IS NULL;
    PERFORM public.koala_memory_switch_lock(org, false);
    SELECT c.status INTO current_status FROM public.koala_organization_memory_connections c
      WHERE c.organization_id = org;
    CONTINUE WHEN current_status IS NULL OR current_status = 'off'
      OR (current_status IN ('migrating', 'migrating_back')
        AND current_setting('koala.memory_move', true) = org);
    RAISE EXCEPTION 'Organization memory is kept in Arkbrain' USING ERRCODE = 'P0001',
      HINT = 'koala_memory_in_arkbrain';
  END LOOP;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

-- The row trigger runs after an update or delete has locked its row. A move closing in that moment
-- holds the switch lock and waits for the row: each statement first waits for running moves, before
-- it locks any row. The move itself, which already holds its lock, skips this.
CREATE FUNCTION koala_wait_for_memory_moves() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  org text;
BEGIN
  IF coalesce(current_setting('koala.memory_move', true), '') <> '' THEN
    RETURN NULL;
  END IF;
  FOR org IN SELECT c.organization_id FROM public.koala_organization_memory_connections c
    WHERE c.status IN ('migrating', 'migrating_back') ORDER BY c.organization_id
  LOOP
    PERFORM public.koala_memory_switch_lock(org, false);
  END LOOP;
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  memory_table text;
BEGIN
  FOREACH memory_table IN ARRAY ARRAY['memory_documents', 'memory_revisions', 'member_memory_documents',
    'member_memory_revisions', 'memory_suggestions', 'koala_pilot_memory_entries', 'koala_pilot_memory_revisions']
  LOOP
    EXECUTE format('CREATE TRIGGER koala_wait_for_memory_moves BEFORE INSERT OR UPDATE OR DELETE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION koala_wait_for_memory_moves()', memory_table);
    EXECUTE format('CREATE TRIGGER koala_guard_base_memory BEFORE INSERT OR UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION koala_guard_base_memory_write()', memory_table);
  END LOOP;
END;
$$;

COMMIT;
