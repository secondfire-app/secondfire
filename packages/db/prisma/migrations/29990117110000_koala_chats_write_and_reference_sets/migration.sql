-- Koala fork: admit personal message counters and resolve indirect references once per statement.
BEGIN;
ALTER POLICY koala_chats_visibility ON threads WITH CHECK (
  (SELECT app_rls_bypass()) OR id IN (SELECT koala_chats_writable_threads())
  OR ("isPrimary" AND koala_thread_targets_visible("botId","helperBotId","groupId","externalConversationId"))
);
REVOKE ALL ON FUNCTION koala_chats_routine_target(),koala_chats_run_target() FROM PUBLIC;

CREATE OR REPLACE FUNCTION koala_chats_readable_artifacts() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp AS $$
  WITH access AS MATERIALIZED (SELECT * FROM public.koala_chats_access_rows()),
  cutoff AS (SELECT public.koala_chats_privacy_since(NULLIF(current_setting('app.space_id',true),'')) AS at)
  SELECT a.id FROM public.artifacts a CROSS JOIN cutoff
  WHERE a."spaceId"=NULLIF(current_setting('app.space_id',true),'')
    AND public.koala_company_role(a."spaceId") IS NOT NULL
    AND (NOT EXISTS (SELECT 1 FROM public.koala_chats_artifacts c WHERE c."artifactId"=a.id)
      OR EXISTS (SELECT 1 FROM public.koala_chats_artifacts c JOIN access r ON r.thread_id=c."threadId"
        LEFT JOIN public.messages m ON m.id=c."messageId"
        WHERE c."artifactId"=a.id AND (r.full_history OR (c."createdAt">=cutoff.at
          AND (c."messageId" IS NULL OR m."createdAt">=cutoff.at)))))
$$;
REVOKE ALL ON FUNCTION koala_chats_readable_artifacts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_readable_artifacts() TO rakazo_app;
ALTER POLICY koala_chats_visibility ON artifacts USING (
  (SELECT app_rls_bypass()) OR id IN (SELECT koala_chats_readable_artifacts())
);

-- These two upstream tables previously had no row policies. Their new parent barrier
-- must have a permissive base policy too; accounting entries remain system-only.
DROP POLICY IF EXISTS koala_chats_system ON external_effects;
CREATE POLICY koala_chats_system ON external_effects USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_tenant ON external_effects;
CREATE POLICY koala_chats_tenant ON external_effects USING (
  "spaceId"=NULLIF(current_setting('app.space_id',true),'') AND
  (SELECT koala_company_role(NULLIF(current_setting('app.space_id',true),''))) IS NOT NULL
);
DROP POLICY IF EXISTS koala_chats_system ON model_credit_entries;
CREATE POLICY koala_chats_system ON model_credit_entries USING ((SELECT app_rls_bypass()));

-- Durable financial/feedback records can outlive the deleted principal. The old
-- agent-deletion policy still limits these orphan rows to current company managers.
CREATE OR REPLACE FUNCTION koala_chats_orphan_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT r."threadId" FROM (
    SELECT "threadId","spaceId","botId" FROM public.payments
    UNION ALL SELECT "threadId","spaceId","botId" FROM public.purchases
    UNION ALL SELECT "threadId","spaceId","botId" FROM public.feedback_reports
  ) r JOIN public.bot_deletions d ON d.id=r."botId" AND d."spaceId"=r."spaceId"
  LEFT JOIN public.threads t ON t.id=r."threadId"
  WHERE t.id IS NULL AND r."spaceId"=NULLIF(current_setting('app.space_id',true),'')
    AND public.koala_company_role(r."spaceId") IN ('owner','companyAdmin')
$$;
REVOKE ALL ON FUNCTION koala_chats_orphan_threads() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_orphan_threads() TO rakazo_app;
DO $$ DECLARE name TEXT; predicate TEXT;
BEGIN
  FOREACH name IN ARRAY ARRAY['payments','purchases','feedback_reports'] LOOP
    SELECT pg_get_expr(polqual,polrelid) INTO predicate FROM pg_policy
      WHERE polrelid=to_regclass(name) AND polname='koala_chats_visibility';
    EXECUTE format('ALTER POLICY koala_chats_visibility ON %I USING ((%s) OR "threadId" IN (SELECT koala_chats_orphan_threads()))',name,predicate);
  END LOOP;
  -- A durable feedback row can also name a run deleted with the agent.
  ALTER POLICY koala_chats_parent_visibility ON feedback_reports USING (
    (SELECT app_rls_bypass()) OR "runId" IS NULL OR "runId" IN (SELECT id FROM runs)
    OR "threadId" IN (SELECT koala_chats_orphan_threads())
  );
END $$;
COMMIT;
