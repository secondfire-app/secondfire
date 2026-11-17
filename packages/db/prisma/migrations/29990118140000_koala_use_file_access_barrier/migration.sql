-- Koala fork: internal file lifecycle tables satisfy the fail-closed agent coverage check.
BEGIN;
DROP POLICY IF EXISTS koala_access_visibility ON koala_use_file_cleanup;
CREATE POLICY koala_access_visibility ON koala_use_file_cleanup AS RESTRICTIVE
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_access_visibility ON koala_use_file_writes;
CREATE POLICY koala_access_visibility ON koala_use_file_writes AS RESTRICTIVE
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
COMMIT;
