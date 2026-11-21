-- Koala fork: upstream tables arrive after the existing access and chat barriers
-- on installed databases. Renew them without changing the upstream grants.
-- Explicitly rebuild nonce policies so fresh and upgraded installations converge.
BEGIN;
SELECT public.koala_refresh_barriers(ARRAY[
  'native_calendar_requests',
  'pruned_message_nonces'
]);
COMMIT;
