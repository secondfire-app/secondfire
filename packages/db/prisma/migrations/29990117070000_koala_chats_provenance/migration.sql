-- Koala fork: provenance is recorded from actual execution, never inferred from permission grants.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_chats_run_features (
  "threadId" TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  "runId" TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  feature TEXT NOT NULL CHECK(feature IN ('actions','email','files','computer','instructions','memory','activity')),
  "createdAt" TIMESTAMP NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("runId",feature)
);
ALTER TABLE koala_chats_run_features ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_chats_system ON koala_chats_run_features;
CREATE POLICY koala_chats_system ON koala_chats_run_features USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_tenant ON koala_chats_run_features;
CREATE POLICY koala_chats_tenant ON koala_chats_run_features FOR SELECT USING ("runId" IN (SELECT id FROM runs));
DROP POLICY IF EXISTS koala_chats_visibility ON koala_chats_run_features;
CREATE POLICY koala_chats_visibility ON koala_chats_run_features AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR "runId" IN (SELECT id FROM runs));
DROP POLICY IF EXISTS koala_access_visibility ON koala_chats_run_features;
CREATE POLICY koala_access_visibility ON koala_chats_run_features AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR "threadId" IN (SELECT koala_chats_readable_threads()));

-- A retained owner's attachment belongs to their chat even when agent access was removed.
DO $$ DECLARE old_predicate TEXT;
BEGIN
  SELECT pg_get_expr(polqual,polrelid) INTO old_predicate FROM pg_policy
    WHERE polrelid='artifacts'::regclass AND polname='koala_access_visibility';
  IF old_predicate IS NOT NULL AND position('koala_chats_own_threads' IN old_predicate)=0 THEN
    old_predicate:=replace(old_predicate,'SELECT app_rls_bypass() AS app_rls_bypass','SELECT false AS bypass_disabled');
    EXECUTE format('ALTER POLICY koala_access_visibility ON artifacts USING ((SELECT app_rls_bypass()) OR (%s)
      OR id IN (SELECT "artifactId" FROM koala_chats_artifacts WHERE "threadId" IN (SELECT koala_chats_own_threads()))
      OR "runId" IN (SELECT id FROM runs WHERE "threadId" IN (SELECT koala_chats_own_threads())))',old_predicate);
  END IF;
END $$;
COMMIT;
