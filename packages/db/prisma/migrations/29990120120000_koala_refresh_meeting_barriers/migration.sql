-- Koala fork: upstream meeting tables also arrive after the fork's existing barriers
-- on upgraded installations. Renew their agent visibility without changing grants.
BEGIN;
SELECT public.koala_refresh_barriers(ARRAY[
  'meeting_sessions',
  'meeting_calendar_authorizations',
  'meeting_calendar_rules'
]);
COMMIT;
