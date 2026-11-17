-- Koala fork: every semantic export uses the same current common/chat classification.
BEGIN;
CREATE OR REPLACE FUNCTION koala_use_thread_private(target_thread TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE WHEN (SELECT public.app_rls_bypass()) OR target_thread IN (SELECT public.koala_use_full_threads())
    THEN COALESCE((SELECT NOT t."isPrimary"
      AND EXISTS(SELECT 1 FROM public.koala_chats c WHERE c."threadId"=t.id)
      AND NOT EXISTS(SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId"=t.id AND s.recipient='everyone')
      AND (SELECT count(*) FROM public.space_members sm WHERE sm."spaceId"=t."spaceId")>1
      FROM public.threads t WHERE t.id=target_thread),true)
    ELSE true END
$$;
REVOKE ALL ON FUNCTION koala_use_thread_private(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_use_thread_private(TEXT) TO rakazo_app;
COMMIT;
