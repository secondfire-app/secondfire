-- Koala fork: derived older text must not bypass the partial-history message barrier.
-- Keep the original encryption location (threads/historyCompactionSummary/id/userId).
BEGIN;
CREATE TABLE IF NOT EXISTS koala_chats_summaries (
  "threadId" TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE
    DEFERRABLE INITIALLY DEFERRED,
  summary TEXT NOT NULL
);
ALTER TABLE koala_chats_summaries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_chats_system ON koala_chats_summaries;
CREATE POLICY koala_chats_system ON koala_chats_summaries USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_tenant ON koala_chats_summaries;
CREATE POLICY koala_chats_tenant ON koala_chats_summaries FOR SELECT
  USING ("threadId" IN (SELECT koala_chats_full_history_threads()));
DROP POLICY IF EXISTS koala_chats_visibility ON koala_chats_summaries;
CREATE POLICY koala_chats_visibility ON koala_chats_summaries AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR "threadId" IN (SELECT koala_chats_full_history_threads()));
DROP POLICY IF EXISTS koala_access_visibility ON koala_chats_summaries;
CREATE POLICY koala_access_visibility ON koala_chats_summaries AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR "threadId" IN (SELECT koala_chats_full_history_threads()));

-- Copy bytes verbatim, including existing ciphertext. Replays never erase stored summaries.
INSERT INTO koala_chats_summaries ("threadId",summary)
SELECT id,"historyCompactionSummary" FROM threads
WHERE "botId" IS NOT NULL AND "historyCompactionSummary" IS NOT NULL
ON CONFLICT ("threadId") DO UPDATE SET summary=EXCLUDED.summary;
DROP TRIGGER IF EXISTS koala_chats_store_summary ON threads;
UPDATE threads SET "historyCompactionSummary"=NULL
WHERE "botId" IS NOT NULL AND "historyCompactionSummary" IS NOT NULL;

CREATE OR REPLACE FUNCTION koala_chats_store_summary() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW."botId" IS NOT NULL THEN
    IF NEW."historyCompactionSummary" IS NULL THEN
      DELETE FROM public.koala_chats_summaries WHERE "threadId"=NEW.id;
    ELSE
      INSERT INTO public.koala_chats_summaries ("threadId",summary)
      VALUES (NEW.id,NEW."historyCompactionSummary")
      ON CONFLICT ("threadId") DO UPDATE SET summary=EXCLUDED.summary;
      NEW."historyCompactionSummary":=NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER koala_chats_store_summary BEFORE INSERT OR UPDATE OF "historyCompactionSummary" ON threads
  FOR EACH ROW EXECUTE FUNCTION koala_chats_store_summary();
REVOKE ALL ON FUNCTION koala_chats_store_summary() FROM PUBLIC;

-- The service projects a redacted chat row for oversight readers; raw metadata contains a title.
ALTER POLICY koala_chats_visibility ON koala_chats USING (
  (SELECT app_rls_bypass()) OR "threadId" IN (SELECT koala_chats_full_history_threads())
);
COMMIT;
