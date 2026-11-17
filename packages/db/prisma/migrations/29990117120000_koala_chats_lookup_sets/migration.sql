-- Koala fork: avoid recursive policy expansion in principal admission and retained-chat search.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_legacy_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT "threadId" FROM public.koala_chats
  WHERE "spaceId"=NULLIF(current_setting('app.space_id',true),'') AND "isLegacy"
$$;
CREATE OR REPLACE FUNCTION koala_chats_search_agents() RETURNS TABLE(id TEXT,name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT b.id,b.name FROM public.bots b
  WHERE b."spaceId"=NULLIF(current_setting('app.space_id',true),'') AND b."archivedAt" IS NULL
    AND public.koala_company_role(b."spaceId") IS NOT NULL
    AND (b.id IN (SELECT public.koala_visible_bots()) OR EXISTS (
      SELECT 1 FROM public.koala_chats c WHERE c."botId"=b.id
        AND c."ownerUserId"=NULLIF(current_setting('app.user_id',true),'')
        AND (c.kind='personal' OR c."isLegacy")))
$$;
REVOKE ALL ON FUNCTION koala_chats_legacy_threads(),koala_chats_search_agents() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_legacy_threads(),koala_chats_search_agents() TO rakazo_app;
ALTER POLICY koala_chats_visibility ON threads USING (
  (SELECT app_rls_bypass()) OR id IN (SELECT koala_chats_readable_threads())
  OR ("isPrimary" AND "botId" IN (SELECT koala_chats_activity_bots())
    AND id NOT IN (SELECT koala_chats_legacy_threads()))
  OR ("isPrimary" AND "botId" IS NULL AND koala_thread_targets_visible("botId","helperBotId","groupId","externalConversationId"))
);
COMMIT;
