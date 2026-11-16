-- Koala fork: additive restrictive policies. Upstream policies remain untouched.
BEGIN;
CREATE OR REPLACE FUNCTION koala_can_see_bot(target_bot TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_effective_bot_access(target_bot)->>'level' <> 'hidden'
$$;
CREATE OR REPLACE FUNCTION koala_can_see_group(target_group TEXT, target_user TEXT DEFAULT NULL) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.chat_groups g
    WHERE g.id=target_group AND public.koala_company_role(g."spaceId",target_user) IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.chat_group_members m WHERE m."groupId"=g.id
      AND public.koala_effective_bot_access(m."botId",target_user)->>'level'='hidden'))
$$;
CREATE OR REPLACE FUNCTION koala_can_see_thread(target_thread TEXT, target_user TEXT DEFAULT NULL) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.threads t
    WHERE t.id=target_thread AND public.koala_company_role(t."spaceId",target_user) IS NOT NULL
    AND CASE
      WHEN t."botId" IS NOT NULL THEN public.koala_effective_bot_access(t."botId",target_user)->>'level'<>'hidden'
      WHEN t."helperBotId" IS NOT NULL THEN public.koala_effective_bot_access(t."helperBotId",target_user)->>'level'<>'hidden'
      WHEN t."groupId" IS NOT NULL THEN public.koala_can_see_group(t."groupId",target_user)
      WHEN t."externalConversationId" IS NOT NULL THEN EXISTS (
        SELECT 1 FROM public.external_conversations c WHERE c.id=t."externalConversationId"
          AND public.koala_effective_bot_access(c."botId",target_user)->>'level'<>'hidden')
      ELSE false END)
$$;

-- The inventory is derived from real columns, including fork tables outside Prisma.
-- All references on a row must pass: messages in a group cannot expose a hidden sender.
DO $$
DECLARE
  entry RECORD;
  column_name TEXT;
  predicate TEXT;
  had_rls BOOLEAN;
BEGIN
  FOR entry IN
    SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=current_schema() AND c.relkind='r' AND (
      c.relname IN ('bots','chat_groups') OR EXISTS (
        SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped
          AND a.attname IN ('botId','threadId','helperBotId')))
  LOOP
    SELECT relrowsecurity INTO had_rls FROM pg_class WHERE oid=entry.name::regclass;
    IF entry.name='bots' THEN predicate:='(SELECT koala_can_see_bot(id))';
    ELSIF entry.name='threads' THEN predicate:='(SELECT koala_can_see_thread(id))';
    ELSIF entry.name='chat_groups' THEN predicate:='(SELECT koala_can_see_group(id))';
    ELSE
      predicate:='true';
      FOR column_name IN SELECT a.attname FROM pg_attribute a WHERE a.attrelid=entry.name::regclass
        AND NOT a.attisdropped AND a.attname IN ('botId','helperBotId','threadId','groupId')
      LOOP
        predicate:=predicate||format(' AND (%I IS NULL OR (SELECT %I(%I)))',column_name,
          CASE WHEN column_name='threadId' THEN 'koala_can_see_thread'
            WHEN column_name='groupId' THEN 'koala_can_see_group' ELSE 'koala_can_see_bot' END,column_name);
      END LOOP;
    END IF;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',entry.name);
    IF NOT had_rls THEN
      EXECUTE format('CREATE POLICY koala_access_system ON %I USING ((SELECT app_rls_bypass()))',entry.name);
      -- Formerly unprotected tables only open in an identified tenant context. Unassigned
      -- email addresses belong to the system pool and have no tenant to expose them to.
      EXECUTE format('CREATE POLICY koala_access_tenant ON %I USING (NULLIF(current_setting(''app.user_id'',true),'''') IS NOT NULL AND NULLIF(current_setting(''app.space_id'',true),'''') IS NOT NULL AND %s%s)',
        entry.name,predicate,CASE WHEN entry.name='bot_email_addresses' THEN ' AND "botId" IS NOT NULL' ELSE '' END);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename=entry.name AND policyname='koala_access_visibility') THEN
      EXECUTE format('CREATE POLICY koala_access_visibility ON %I AS RESTRICTIVE USING ((SELECT app_rls_bypass()) OR (%s))',entry.name,predicate);
    END IF;
  END LOOP;
END $$;

-- Indirect children are protected through their already filtered parent, including history.
DO $$
DECLARE entry RECORD; had_rls BOOLEAN;
BEGIN
  FOR entry IN SELECT * FROM (VALUES
    ('memory_revisions','EXISTS (SELECT 1 FROM memory_documents p WHERE p.id="documentId")'),
    ('attempts','EXISTS (SELECT 1 FROM runs p WHERE p.id="runId")'),
    ('page_versions','EXISTS (SELECT 1 FROM pages p WHERE p.id="pageId")'),
    ('messaging_channel_members','EXISTS (SELECT 1 FROM messaging_channels p WHERE p.id="channelId")')
  ) AS rows(name,predicate) LOOP
    SELECT relrowsecurity INTO had_rls FROM pg_class WHERE oid=entry.name::regclass;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',entry.name);
    IF NOT had_rls THEN
      EXECUTE format('CREATE POLICY koala_access_system ON %I USING ((SELECT app_rls_bypass()))',entry.name);
      EXECUTE format('CREATE POLICY koala_access_tenant ON %I USING (%s)',entry.name,entry.predicate);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename=entry.name AND policyname='koala_access_visibility') THEN
      EXECUTE format('CREATE POLICY koala_access_visibility ON %I AS RESTRICTIVE USING ((SELECT app_rls_bypass()) OR (%s))',entry.name,entry.predicate);
    END IF;
  END LOOP;
END $$;
COMMIT;
