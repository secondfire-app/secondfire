-- Koala fork: new rows are checked against their targets, not a row that does not exist yet.
BEGIN;
CREATE OR REPLACE FUNCTION koala_thread_targets_visible(
  target_bot TEXT, target_helper TEXT, target_group TEXT, target_external TEXT, target_user TEXT DEFAULT NULL
) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT num_nonnulls(target_bot,target_helper,target_group,target_external)>0
    AND (target_bot IS NULL OR public.koala_effective_bot_access(target_bot,target_user)->>'level'<>'hidden')
    AND (target_helper IS NULL OR public.koala_effective_bot_access(target_helper,target_user)->>'level'<>'hidden')
    AND (target_group IS NULL OR public.koala_can_see_group(target_group,target_user))
    AND (target_external IS NULL OR EXISTS (SELECT 1 FROM public.external_conversations c
      WHERE c.id=target_external AND public.koala_effective_bot_access(c."botId",target_user)->>'level'<>'hidden'))
$$;
CREATE OR REPLACE FUNCTION koala_can_see_thread(target_thread TEXT, target_user TEXT DEFAULT NULL) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.threads t WHERE t.id=target_thread
    AND public.koala_company_role(t."spaceId",target_user) IS NOT NULL
    AND public.koala_thread_targets_visible(t."botId",t."helperBotId",t."groupId",t."externalConversationId",target_user))
$$;
ALTER POLICY koala_access_visibility ON bots WITH CHECK (
  (SELECT app_rls_bypass()) OR koala_company_role("spaceId") IN ('owner','companyAdmin')
);
ALTER POLICY koala_access_visibility ON threads WITH CHECK (
  (SELECT app_rls_bypass()) OR koala_thread_targets_visible("botId","helperBotId","groupId","externalConversationId")
);
ALTER POLICY koala_access_visibility ON chat_groups WITH CHECK (
  (SELECT app_rls_bypass()) OR koala_company_role("spaceId") IS NOT NULL
);
-- The additive tenant policy on this formerly unprotected table needs the same insert check.
ALTER POLICY koala_access_tenant ON chat_groups WITH CHECK (koala_company_role("spaceId") IS NOT NULL);
COMMIT;
