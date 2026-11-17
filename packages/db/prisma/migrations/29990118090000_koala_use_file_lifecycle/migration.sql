-- Koala fork: durable folder cleanup and short write leases, without transactions over computer I/O.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_use_file_cleanup (
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  "threadKey" TEXT NOT NULL,
  generation INTEGER NOT NULL,
  "botId" TEXT REFERENCES bots(id) ON DELETE SET NULL,
  "botKey" TEXT NOT NULL,
  "computerIds" TEXT[] NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  "purgedAt" TIMESTAMP(3),
  PRIMARY KEY ("spaceId","threadKey",generation)
);
CREATE INDEX IF NOT EXISTS koala_use_file_cleanup_pending_idx ON koala_use_file_cleanup ("createdAt") WHERE "purgedAt" IS NULL;
CREATE TABLE IF NOT EXISTS koala_use_file_writes (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  "botId" TEXT NOT NULL,
  "threadKey" TEXT,
  generation INTEGER,
  token TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
ALTER TABLE koala_use_file_cleanup ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_use_file_writes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_use_system ON koala_use_file_cleanup;
CREATE POLICY koala_use_system ON koala_use_file_cleanup USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_use_system ON koala_use_file_writes;
CREATE POLICY koala_use_system ON koala_use_file_writes USING ((SELECT app_rls_bypass()));
GRANT SELECT,INSERT,UPDATE,DELETE ON koala_use_file_cleanup,koala_use_file_writes TO rakazo_app;

CREATE OR REPLACE FUNCTION koala_use_mark_thread_files_removed(target_thread TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  INSERT INTO public.koala_use_file_cleanup ("spaceId","threadKey",generation,"botId","botKey","computerIds")
  SELECT t."spaceId",t.id,t."historyCompactionGeneration",t."botId",t."botId",
    ARRAY(SELECT DISTINCT computer_id FROM (
      SELECT b."computerId" AS computer_id FROM public.bots b WHERE b.id=t."botId"
      UNION SELECT o."fileComputerId" FROM public.koala_use_origins o WHERE o.kind='file' AND o."sourceThreadId"=t.id
    ) ids WHERE computer_id IS NOT NULL)
  FROM public.threads t WHERE t.id=target_thread AND t."botId" IS NOT NULL
  ON CONFLICT ("spaceId","threadKey",generation) DO NOTHING;
  UPDATE public.koala_use_origins SET "removedAt"=clock_timestamp(),"purgedAt"=NULL
    WHERE kind='file' AND "sourceThreadId"=target_thread AND "chatScoped" AND "removedAt" IS NULL;
  UPDATE public.koala_use_origins o SET "removedAt"=clock_timestamp(),"purgedAt"=NULL,"artifactStorageKey"=a."storageKey"
    FROM public.artifacts a WHERE o.kind='artifact' AND o."itemId"=a.id AND o."sourceThreadId"=target_thread AND o."chatScoped";
  DELETE FROM public.artifacts a USING public.koala_use_origins o
    WHERE o.kind='artifact' AND o."itemId"=a.id AND o."sourceThreadId"=target_thread AND o."chatScoped";
END $$;
REVOKE ALL ON FUNCTION koala_use_mark_thread_files_removed(TEXT) FROM PUBLIC;
COMMIT;
