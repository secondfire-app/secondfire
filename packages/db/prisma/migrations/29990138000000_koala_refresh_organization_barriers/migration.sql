-- Koala fork, 27/11/2026: upstream adds organization login grants after an installed
-- database has already applied the earlier Koala catalog scans. Keep their history
-- immutable and protect the new agent reference on upgrades as on fresh installs.
BEGIN;
SELECT public.koala_refresh_barriers(ARRAY['organization_login_grants']);
COMMIT;
