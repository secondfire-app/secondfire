-- Koala fork: clearing a conversation removes its private durable records, too.
BEGIN;
CREATE OR REPLACE FUNCTION koala_use_clear_thread(target_thread TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT (public.app_rls_bypass() OR public.koala_can_write_thread(target_thread)) THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE='42501';
  END IF;
  -- Same lock order as message writers and clearThread.
  PERFORM id FROM public.threads WHERE id=target_thread FOR NO KEY UPDATE;
  DELETE FROM public.memory_documents WHERE id IN (SELECT "itemId" FROM public.koala_use_origins
    WHERE kind='memory' AND "sourceThreadId"=target_thread AND "chatScoped");
  DELETE FROM public.scratchpad_items WHERE id IN (SELECT "itemId" FROM public.koala_use_origins
    WHERE kind='scratchpad' AND "sourceThreadId"=target_thread AND "chatScoped");
  DELETE FROM public.ticket_comments WHERE id IN (SELECT "itemId" FROM public.koala_use_origins
    WHERE kind='comment' AND "sourceThreadId"=target_thread AND "chatScoped");
  DELETE FROM public.tickets WHERE id IN (SELECT "itemId" FROM public.koala_use_origins
    WHERE kind='ticket' AND "sourceThreadId"=target_thread AND "chatScoped");
END $$;
REVOKE ALL ON FUNCTION koala_use_clear_thread(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_use_clear_thread(TEXT) TO rakazo_app;
COMMIT;
