-- Koala fork: INSERT RETURNING evaluates RLS before an AFTER trigger can create chat metadata.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_activity_bots() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT a.bot_id FROM public.koala_effective_bot_access_rows(NULL,NULL,false) a
  WHERE a.access->>'level'='full' OR (a.access->>'level'='limited' AND
    COALESCE((public.koala_effective_bot_access(a.bot_id)->'boundaries'->>'activity')::boolean,false))
$$;
REVOKE ALL ON FUNCTION koala_chats_activity_bots() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_activity_bots() TO rakazo_app;
ALTER POLICY koala_chats_visibility ON threads USING (
  (SELECT app_rls_bypass()) OR id IN (SELECT koala_chats_readable_threads())
  OR ("isPrimary" AND "botId" IN (SELECT koala_chats_activity_bots())
    AND id NOT IN (SELECT "threadId" FROM koala_chats WHERE "isLegacy"))
  OR ("isPrimary" AND "botId" IS NULL AND koala_thread_targets_visible("botId","helperBotId","groupId","externalConversationId"))
) WITH CHECK (
  (SELECT app_rls_bypass()) OR ("isPrimary" AND koala_thread_targets_visible("botId","helperBotId","groupId","externalConversationId"))
);
COMMIT;
