-- Koala fork: deleting an agent must not erase privacy before dependent resources.
BEGIN;
ALTER TABLE koala_use_origins DROP CONSTRAINT IF EXISTS "koala_use_origins_botId_fkey";
ALTER TABLE koala_use_origins ADD CONSTRAINT "koala_use_origins_botId_fkey"
  FOREIGN KEY ("botId") REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE;
CREATE OR REPLACE FUNCTION koala_use_mark_thread_files_removed(target_thread TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  INSERT INTO public.koala_use_file_cleanup ("spaceId","threadKey",generation,"botId","botKey","computerIds")
  SELECT t."spaceId",t.id,t."historyCompactionGeneration",(SELECT b.id FROM public.bots b WHERE b.id=t."botId"),t."botId",
    ARRAY(SELECT DISTINCT computer_id FROM (
      SELECT b."computerId" AS computer_id FROM public.bots b WHERE b.id=t."botId"
      UNION SELECT o."fileComputerId" FROM public.koala_use_origins o WHERE o.kind='file' AND o."sourceThreadId"=t.id
    ) ids WHERE computer_id IS NOT NULL)
  FROM public.threads t WHERE t.id=target_thread AND t."botId" IS NOT NULL
  ON CONFLICT ("spaceId","threadKey",generation) DO NOTHING;
  UPDATE public.koala_use_origins SET "removedAt"=clock_timestamp(),"purgedAt"=NULL
    WHERE kind='file' AND "sourceThreadId"=target_thread AND "chatScoped" AND "removedAt" IS NULL;
  -- The attachment still belongs to its remaining chats. Remove this binding first,
  -- then retain a private provenance anchor until its last chat is removed.
  DELETE FROM public.koala_chats_artifacts WHERE "threadId"=target_thread;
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
