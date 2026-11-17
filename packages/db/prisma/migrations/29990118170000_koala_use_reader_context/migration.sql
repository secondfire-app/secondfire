-- Koala fork: unsigned audience comparisons must fail explicitly, never look like empty sets.
BEGIN;
CREATE OR REPLACE FUNCTION koala_use_chat_readers(target_threads TEXT[])
RETURNS TABLE(thread_id TEXT,user_id TEXT) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
BEGIN
  IF NOT public.app_rls_bypass() THEN
    RAISE EXCEPTION 'Signed system context required' USING ERRCODE='42501';
  END IF;
  RETURN QUERY WITH chats AS MATERIALIZED (
    SELECT c.* FROM public.koala_chats c WHERE c."threadId"=ANY(target_threads) AND c.kind='personal'
  ), members AS MATERIALIZED (
    SELECT m."spaceId",m."userId" FROM public.space_members m
    WHERE m."spaceId" IN (SELECT "spaceId" FROM chats)
  ), access AS MATERIALIZED (
    SELECT m."userId",a.bot_id,a.access FROM members m CROSS JOIN LATERAL public.koala_effective_bot_access_rows(
      m."userId",ARRAY(SELECT DISTINCT "botId" FROM chats WHERE "spaceId"=m."spaceId"),false) a
  )
  SELECT c."threadId",m."userId" FROM chats c JOIN members m ON m."spaceId"=c."spaceId"
  LEFT JOIN access a ON a."userId"=m."userId" AND a.bot_id=c."botId"
  WHERE c."ownerUserId"=m."userId" OR (a.access->>'level'<>'hidden'
    AND NOT EXISTS (SELECT 1 FROM public.koala_chats_exits e WHERE e."threadId"=c."threadId" AND e."userId"=m."userId")
    AND EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId"=c."threadId" AND (
      s.recipient='everyone' OR s."userId"=m."userId" OR EXISTS (
        SELECT 1 FROM public.koala_access_team_members tm WHERE tm."teamId"=s."teamId" AND tm."userId"=m."userId"))));
END $$;
REVOKE ALL ON FUNCTION koala_use_chat_readers(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_use_chat_readers(TEXT[]) TO rakazo_app;
COMMIT;
