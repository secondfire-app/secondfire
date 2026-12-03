-- Koala, 3 dicembre. Compute the signed system check once per statement.
-- Only the reviewed invitation service can access these rows.
BEGIN;
ALTER POLICY koala_guest_review_system ON koala_chat_guest_reviews
  USING ((SELECT public.app_rls_bypass()));
ALTER POLICY koala_access_visibility ON koala_chat_guest_reviews
  USING ((SELECT public.app_rls_bypass()));
ALTER POLICY koala_chats_visibility ON koala_chat_guest_reviews
  USING ((SELECT public.app_rls_bypass()));
ALTER POLICY koala_chats_insert ON koala_chat_guest_reviews
  WITH CHECK ((SELECT public.app_rls_bypass()));
ALTER POLICY koala_chats_update ON koala_chat_guest_reviews
  USING ((SELECT public.app_rls_bypass()))
  WITH CHECK ((SELECT public.app_rls_bypass()));
ALTER POLICY koala_chats_delete ON koala_chat_guest_reviews
  USING ((SELECT public.app_rls_bypass()));
COMMIT;
