-- Koala fork: the consultant system policies take the shape every other system policy has,
-- USING the bypass check alone. Without WITH CHECK, PostgreSQL applies USING to writes too.
-- Safe to replay; the original consultant migration stays as it was applied.
BEGIN;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounts','assignments','invites','shares','comments','reads'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS consultant_system ON %I', 'koala_consultant_' || t);
    EXECUTE format('CREATE POLICY consultant_system ON %I USING ((SELECT app_rls_bypass()))', 'koala_consultant_' || t);
  END LOOP;
END $$;
COMMIT;
