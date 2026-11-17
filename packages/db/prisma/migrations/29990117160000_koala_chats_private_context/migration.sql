-- Koala fork: primary is routing, never an authorization grant.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_is_private(target_thread TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  -- A guessed inaccessible identifier and a missing identifier both fail closed.
  SELECT CASE WHEN (SELECT public.app_rls_bypass()) OR public.koala_can_read_thread(target_thread)
    THEN COALESCE((SELECT NOT EXISTS (SELECT 1 FROM public.koala_chats_shares s
      WHERE s."threadId"=c."threadId" AND s.recipient='everyone')
      FROM public.koala_chats c WHERE c."threadId"=target_thread),false)
    ELSE true END
$$;
CREATE OR REPLACE FUNCTION koala_chats_managed_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT "threadId" FROM public.koala_chats
  WHERE "spaceId"=NULLIF(current_setting('app.space_id',true),'')
$$;
REVOKE ALL ON FUNCTION koala_chats_is_private(TEXT),koala_chats_managed_threads() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_is_private(TEXT),koala_chats_managed_threads() TO rakazo_app;

-- INSERT RETURNING precedes the primary metadata AFTER trigger. This exception is only for
-- a row with no chat record yet, never an existing private chat whose routing flag changed.
ALTER POLICY koala_chats_visibility ON threads USING (
  (SELECT app_rls_bypass()) OR id IN (SELECT koala_chats_readable_threads())
  OR (id NOT IN (SELECT koala_chats_managed_threads()) AND (
    "botId" IN (SELECT koala_chats_activity_bots())
    OR ("botId" IS NULL AND koala_thread_targets_visible("botId","helperBotId","groupId","externalConversationId"))
  ))
) WITH CHECK (
  (SELECT app_rls_bypass()) OR id IN (SELECT koala_chats_writable_threads())
  OR (id NOT IN (SELECT koala_chats_managed_threads())
    AND koala_thread_targets_visible("botId","helperBotId","groupId","externalConversationId"))
);
COMMIT;
