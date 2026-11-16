-- Koala fork: a fresh event may repeat an older message's text (edits, reactions, ask updates).
-- The encrypted event envelope deliberately keeps messageId queryable.
BEGIN;
DROP POLICY IF EXISTS koala_chats_event_message_visibility ON events;
CREATE POLICY koala_chats_event_message_visibility ON events AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR payload->>'messageId' IS NULL
    OR payload->>'messageId' IN (SELECT id FROM messages));
COMMIT;
