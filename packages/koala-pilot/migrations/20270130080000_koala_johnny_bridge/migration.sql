BEGIN;

CREATE POLICY johnny_settings_system ON koala_johnny_settings FOR SELECT USING ((SELECT app_rls_bypass()));
CREATE POLICY johnny_check_system ON koala_johnny_settings FOR UPDATE USING ((SELECT app_rls_bypass()));
CREATE POLICY johnny_connections_system ON koala_johnny_connections USING ((SELECT app_rls_bypass()));
CREATE POLICY johnny_cases_system_read ON koala_johnny_cases FOR SELECT USING ((SELECT app_rls_bypass()));
CREATE POLICY johnny_cases_system_update ON koala_johnny_cases FOR UPDATE USING ((SELECT app_rls_bypass()));
CREATE POLICY johnny_review_receipts_system ON koala_johnny_review_receipts USING ((SELECT app_rls_bypass()));
CREATE POLICY johnny_follow_system ON koala_johnny_followed FOR SELECT USING ((SELECT app_rls_bypass()));
ALTER POLICY johnny_follow_live_reader ON koala_johnny_followed
  USING ((SELECT app_rls_bypass()) OR reader_id IS NULL OR koala_johnny_room_shared(room_id, reader_id));

CREATE POLICY johnny_rooms_system ON koala_pilot_chats FOR SELECT
  USING ((SELECT app_rls_bypass()) AND NOT practice AND project_id IS NULL);
CREATE POLICY johnny_room_people_system ON koala_pilot_chat_people FOR SELECT USING ((SELECT app_rls_bypass()));
CREATE POLICY johnny_room_messages_system_read ON koala_pilot_chat_messages FOR SELECT
  USING ((SELECT app_rls_bypass()) AND level <> 'riservato' AND cardinality(citations) = 0
    AND EXISTS (SELECT 1 FROM koala_pilot_chats c WHERE c.id = chat_id AND NOT c.practice AND c.project_id IS NULL));
CREATE POLICY johnny_room_messages_system_reply ON koala_pilot_chat_messages FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()) AND author_name = 'Johnny' AND author_id IS NOT NULL AND bot_id IS NULL
    AND (EXISTS (SELECT 1 FROM koala_johnny_cases c WHERE c.room_id = chat_id AND c.closed_at IS NULL)
      OR EXISTS (SELECT 1 FROM koala_johnny_followed f WHERE f.room_id = chat_id)));
CREATE POLICY johnny_room_failures_system ON koala_pilot_chat_answer_requests FOR SELECT USING ((SELECT app_rls_bypass()));

COMMIT;
