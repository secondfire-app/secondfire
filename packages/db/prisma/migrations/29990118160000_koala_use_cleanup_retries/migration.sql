-- Koala fork: bounded cleanup retries, late-writer generations and legacy attachment bindings.
BEGIN;
ALTER TABLE koala_use_file_cleanup ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE koala_use_file_cleanup ADD COLUMN IF NOT EXISTS "nextAttemptAt" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp();
ALTER TABLE koala_use_file_cleanup ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "purgeAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "nextPurgeAt" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp();
CREATE INDEX IF NOT EXISTS koala_use_cleanup_due ON koala_use_file_cleanup ("nextAttemptAt","createdAt") WHERE "purgedAt" IS NULL;
CREATE INDEX IF NOT EXISTS koala_use_origins_purge_due ON koala_use_origins ("nextPurgeAt","removedAt") WHERE "removedAt" IS NOT NULL AND "purgedAt" IS NULL;

CREATE OR REPLACE FUNCTION koala_use_mark_thread_files_removed(target_thread TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  -- Cascading account/space deletion already owns whole-space cleanup. Its parent row can
  -- disappear before thread triggers run, so no child outbox entry may be inserted then.
  IF NOT EXISTS (SELECT 1 FROM public.threads t JOIN public.spaces s ON s.id=t."spaceId" WHERE t.id=target_thread) THEN
    RETURN;
  END IF;
  INSERT INTO public.koala_use_file_cleanup ("spaceId","threadKey",generation,"botId","botKey","computerIds")
  SELECT t."spaceId",t.id,t."historyCompactionGeneration",(SELECT b.id FROM public.bots b WHERE b.id=t."botId"),t."botId",
    ARRAY(SELECT DISTINCT computer_id FROM (
      SELECT b."computerId" AS computer_id FROM public.bots b WHERE b.id=t."botId"
      UNION SELECT o."fileComputerId" FROM public.koala_use_origins o WHERE o.kind='file' AND o."sourceThreadId"=t.id
    ) ids WHERE computer_id IS NOT NULL)
  FROM public.threads t WHERE t.id=target_thread AND t."botId" IS NOT NULL
    AND (public.koala_use_thread_private(t.id) OR EXISTS (
      SELECT 1 FROM public.koala_use_origins o WHERE o.kind='file' AND o."sourceThreadId"=t.id AND o."chatScoped"))
  ON CONFLICT ("spaceId","threadKey",generation) DO NOTHING;
  UPDATE public.koala_use_origins SET "removedAt"=clock_timestamp(),"purgedAt"=NULL
    WHERE kind='file' AND "sourceThreadId"=target_thread AND "chatScoped" AND "removedAt" IS NULL;
  -- The attachment still belongs to its remaining chats. Remove this binding first,
  -- then retain a private provenance anchor until its last chat is removed.
  DELETE FROM public.koala_chats_artifacts c USING public.koala_use_origins o
    WHERE c."threadId"=target_thread AND o.kind='artifact' AND o."itemId"=c."artifactId"
      AND o."chatScoped" AND o."sourceThreadId"=target_thread;
  UPDATE public.koala_use_origins o SET "sourceThreadId"=(
    SELECT c."threadId" FROM public.koala_chats_artifacts c
    WHERE c."artifactId"=o."itemId" ORDER BY c."createdAt",c."threadId" LIMIT 1)
    WHERE o.kind='artifact' AND o."sourceThreadId"=target_thread AND o."chatScoped"
      AND EXISTS (SELECT 1 FROM public.koala_chats_artifacts c WHERE c."artifactId"=o."itemId");
  UPDATE public.koala_use_origins o SET "removedAt"=clock_timestamp(),"purgedAt"=NULL,"artifactStorageKey"=a."storageKey"
    FROM public.artifacts a WHERE o.kind='artifact' AND o."itemId"=a.id AND o."sourceThreadId"=target_thread AND o."chatScoped";
  DELETE FROM public.artifacts a USING public.koala_use_origins o
    WHERE o.kind='artifact' AND o."itemId"=a.id AND o."sourceThreadId"=target_thread AND o."chatScoped";
END $$;
REVOKE ALL ON FUNCTION koala_use_mark_thread_files_removed(TEXT) FROM PUBLIC;
COMMIT;
