-- Koala fork: inherited privacy provenance must not change the original run's reply semantics.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_use_wake_origins (
  "runId" TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  "botId" TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  "threadId" TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  "sourceMessageId" TEXT REFERENCES messages(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS koala_use_wake_origins_message_idx ON koala_use_wake_origins ("sourceMessageId");
CREATE INDEX IF NOT EXISTS koala_use_wake_origins_thread_idx ON koala_use_wake_origins ("threadId");
ALTER TABLE koala_use_wake_origins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_use_system ON koala_use_wake_origins;
CREATE POLICY koala_use_system ON koala_use_wake_origins USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_access_visibility ON koala_use_wake_origins;
CREATE POLICY koala_access_visibility ON koala_use_wake_origins AS RESTRICTIVE USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_visibility ON koala_use_wake_origins;
CREATE POLICY koala_chats_visibility ON koala_use_wake_origins AS RESTRICTIVE FOR SELECT USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_insert ON koala_use_wake_origins;
CREATE POLICY koala_chats_insert ON koala_use_wake_origins AS RESTRICTIVE FOR INSERT WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_update ON koala_use_wake_origins;
CREATE POLICY koala_chats_update ON koala_use_wake_origins AS RESTRICTIVE FOR UPDATE USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_delete ON koala_use_wake_origins;
CREATE POLICY koala_chats_delete ON koala_use_wake_origins AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));
GRANT SELECT,INSERT,UPDATE,DELETE ON koala_use_wake_origins TO rakazo_app;

-- Preserve provenance already written by the first review, then restore upstream reply fields.
INSERT INTO koala_use_wake_origins ("runId","spaceId","botId","threadId","sourceMessageId")
SELECT r.id,r."spaceId",r."botId",r."threadId",m.id FROM runs r JOIN messages m ON m.id=r."sourceMessageId"
WHERE r.trigger IN ('call_end','media','purchase','cloud_agent') AND m.role='user'
  AND m."threadId"=r."threadId" AND m."authorUserId"=r."userId"
ON CONFLICT ("runId") DO NOTHING;
UPDATE runs SET "sourceMessageId"=NULL WHERE trigger IN ('call_end','media','purchase','cloud_agent')
  AND "sourceMessageId" IS NOT NULL;
COMMIT;
