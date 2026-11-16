-- Koala fork: durable records remain available to the deleted agent's company managers.
BEGIN;
CREATE OR REPLACE FUNCTION koala_can_see_deleted_bot(target_bot TEXT, target_space TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT target_bot IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.bots b WHERE b.id=target_bot)
    AND COALESCE(public.koala_company_role(COALESCE(target_space,
      (SELECT d."spaceId" FROM public.bot_deletions d WHERE d.id=target_bot))) IN ('owner','companyAdmin'),false)
    AND NOT EXISTS (SELECT 1 FROM public.bot_deletions d
      WHERE d.id=target_bot AND target_space IS NOT NULL AND d."spaceId"<>target_space)
$$;
REVOKE ALL ON FUNCTION koala_can_see_deleted_bot(TEXT,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_can_see_deleted_bot(TEXT,TEXT) TO rakazo_app;
DO $$
DECLARE entry RECORD; previous TEXT; predicate TEXT;
BEGIN
  FOR entry IN SELECT * FROM (VALUES
    ('messages','(SELECT t."spaceId" FROM threads t WHERE t.id=messages."threadId")'),
    ('events','"spaceId"'), ('usage_records','"spaceId"'), ('payments','"spaceId"'),
    ('purchases','"spaceId"'), ('feedback_reports','"spaceId"'), ('bot_email_sends','NULL::text')
  ) AS rows(name,company) LOOP
    predicate:=format('(SELECT koala_can_see_deleted_bot("botId",%s))',entry.company);
    SELECT qual INTO previous FROM pg_policies
      WHERE schemaname=current_schema() AND tablename=entry.name AND policyname='koala_access_visibility';
    EXECUTE format('ALTER POLICY koala_access_visibility ON %I USING ((%s) OR (%s))',entry.name,previous,predicate);
    -- Add a narrow SELECT grant; upstream user-owned and system-only policies remain intact.
    EXECUTE format('DROP POLICY IF EXISTS koala_access_deleted_read ON %I',entry.name);
    EXECUTE format('CREATE POLICY koala_access_deleted_read ON %I FOR SELECT USING (%s)',entry.name,predicate);
  END LOOP;
END $$;
COMMIT;
