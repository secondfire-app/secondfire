-- Koala fork: a group's INSERT RETURNING checks its company and existing member targets.
BEGIN;
CREATE OR REPLACE FUNCTION koala_group_members_visible(target_group TEXT, target_user TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.chat_group_members m WHERE m."groupId"=target_group
    AND public.koala_effective_bot_access(m."botId",target_user)->>'level'='hidden')
$$;
REVOKE ALL ON FUNCTION koala_group_members_visible(TEXT,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_group_members_visible(TEXT,TEXT) TO rakazo_app;
ALTER POLICY koala_access_visibility ON chat_groups USING (
  (SELECT app_rls_bypass()) OR (koala_company_role("spaceId") IS NOT NULL
    AND (SELECT koala_group_members_visible(id)))
);
ALTER POLICY koala_access_tenant ON chat_groups USING (
  koala_company_role("spaceId") IS NOT NULL AND (SELECT koala_group_members_visible(id))
);
COMMIT;
