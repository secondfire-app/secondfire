-- Koala fork: durable person calls, independent of upstream message and thread schemas.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_person_calls (
  "threadId" TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "messageId" TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ranges JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(ranges) = 'array'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMP(3),
  PRIMARY KEY ("messageId", "userId"),
  FOREIGN KEY ("spaceId", "userId") REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_person_calls_unread_idx ON koala_person_calls("spaceId", "userId", "threadId") WHERE "readAt" IS NULL;
CREATE INDEX IF NOT EXISTS koala_person_calls_thread_idx ON koala_person_calls("threadId");
ALTER TABLE koala_person_calls ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_person_calls' AND policyname = 'koala_person_calls_tenant') THEN
    CREATE POLICY koala_person_calls_tenant ON koala_person_calls
      USING ("spaceId" = NULLIF(current_setting('app.space_id', true), '') AND "userId" = NULLIF(current_setting('app.user_id', true), ''));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_person_calls' AND policyname = 'koala_person_calls_system') THEN
    CREATE POLICY koala_person_calls_system ON koala_person_calls USING ((SELECT app_rls_bypass()));
  END IF;
END $$;
-- Reuse every existing read path, including the sidebar's Mark as Read. Never revive old calls
-- when a later ordinary message marks the chat unread again. Invoker security preserves RLS.
CREATE OR REPLACE FUNCTION koala_person_calls_mark_read() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW.unread THEN
    UPDATE koala_person_calls SET "readAt" = CURRENT_TIMESTAMP
      WHERE "threadId" = NEW."threadId" AND "spaceId" = NEW."spaceId" AND "userId" = NEW."userId" AND "readAt" IS NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_person_calls_read ON thread_reads;
CREATE TRIGGER koala_person_calls_read AFTER UPDATE OF unread ON thread_reads
  FOR EACH ROW EXECUTE FUNCTION koala_person_calls_mark_read();
COMMIT;
