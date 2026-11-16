-- Koala fork: local access also governs approved cross-company connections.
-- The external peer continues to use the existing connection approval, not local grants.
BEGIN;
CREATE OR REPLACE FUNCTION koala_can_see_connection(requester TEXT, target TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.bots b
    WHERE b.id IN (requester,target) AND b."spaceId"=NULLIF(current_setting('app.space_id',true),'')
      AND public.koala_can_see_bot(b.id))
    AND NOT EXISTS (SELECT 1 FROM public.bots b
      WHERE b.id IN (requester,target) AND b."spaceId"=NULLIF(current_setting('app.space_id',true),'')
        AND NOT public.koala_can_see_bot(b.id))
$$;
ALTER TABLE agent_connections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_access_system ON agent_connections;
CREATE POLICY koala_access_system ON agent_connections USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_access_tenant ON agent_connections;
CREATE POLICY koala_access_tenant ON agent_connections
  USING ((SELECT koala_can_see_connection("requesterBotId","targetBotId")))
  WITH CHECK ((SELECT koala_can_see_connection("requesterBotId","targetBotId"))
    AND (SELECT koala_company_role(NULLIF(current_setting('app.space_id',true),''))) IN ('owner','companyAdmin'));
DROP POLICY IF EXISTS koala_access_visibility ON agent_connections;
CREATE POLICY koala_access_visibility ON agent_connections AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR (SELECT koala_can_see_connection("requesterBotId","targetBotId")));
DROP POLICY IF EXISTS koala_access_visibility ON external_messages;
CREATE POLICY koala_access_visibility ON external_messages AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR EXISTS (
    SELECT 1 FROM external_conversations c WHERE c.id="externalConversationId"));
COMMIT;
