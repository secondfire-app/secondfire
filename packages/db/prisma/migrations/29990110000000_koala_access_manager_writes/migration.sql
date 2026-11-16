-- Koala fork: INSERT RETURNING cannot look its new row up through a STABLE function.
BEGIN;
ALTER POLICY koala_access_visibility ON bots USING (
  (SELECT app_rls_bypass()) OR koala_company_role("spaceId") IN ('owner','companyAdmin')
  OR (SELECT koala_can_see_bot(id))
);
ALTER POLICY koala_access_visibility ON threads USING (
  (SELECT app_rls_bypass()) OR koala_thread_targets_visible("botId","helperBotId","groupId","externalConversationId")
);
-- Full agent access permits use, not changing the agent definition or deleting it.
DO $$ DECLARE operation TEXT; BEGIN
  FOREACH operation IN ARRAY ARRAY['UPDATE','DELETE'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema()
      AND tablename='bots' AND policyname='koala_access_manager_'||lower(operation)) THEN
      EXECUTE format('CREATE POLICY %I ON bots AS RESTRICTIVE FOR %s USING
        ((SELECT app_rls_bypass()) OR koala_company_role("spaceId") IN (''owner'',''companyAdmin''))',
        'koala_access_manager_'||lower(operation), operation);
    END IF;
  END LOOP;
END $$;
COMMIT;
