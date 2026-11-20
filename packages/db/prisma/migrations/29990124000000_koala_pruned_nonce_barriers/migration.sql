-- Koala fork: keep replay protection after retention without opening another chat.
-- Older installations already ran the generic barrier scans before this table existed.
-- Reissue the invoker-only scanner with the explicit historical-message exception;
-- all access, source, read-window and write policies for other tables stay unchanged.
BEGIN;
CREATE OR REPLACE FUNCTION public.koala_refresh_barriers(changed_tables text[]) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp SET timezone = 'UTC' AS $$
DECLARE
  rel record;
  rule record;
  col text;
  access_cols constant text[] := ARRAY['botId','helperBotId','assigneeBotId','createdByBotId','authorBotId','threadId'];
  parent_cols constant text[] := ARRAY['messageId','sourceMessageId','threadMessageId','runId'];
  internal_chat boolean;
  dedicated_chat boolean;
  origin_table boolean;
  custom_access boolean;
  custom_read boolean;
  custom_write boolean;
  access_needed boolean;
  direct_chat boolean;
  source_chat boolean;
  parent_chat boolean;
  chat_needed boolean;
  access_sql text;
  direct_sql text;
  source_sql text;
  parent_sql text;
  write_sql text;
  tenant_sql text;
  tenant_refs text;
  expected text[];
  bypass constant text := '(SELECT app_rls_bypass())';
BEGIN
  FOR rel IN
    SELECT c.oid, c.relname::text AS name, c.relrowsecurity AS secured,
      NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid) AS no_policies,
      ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid
        AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS cols,
      ARRAY(SELECT p.polname::text FROM pg_policy p WHERE p.polrelid=c.oid
        AND NOT p.polpermissive AND CASE p.polname
          WHEN 'koala_access_visibility' THEN p.polcmd='*'
          WHEN 'koala_chats_visibility' THEN p.polcmd IN ('*','r')
          WHEN 'koala_chats_source_visibility' THEN p.polcmd IN ('*','r')
          WHEN 'koala_chats_parent_visibility' THEN p.polcmd IN ('*','r')
          WHEN 'koala_chats_insert' THEN p.polcmd='a'
          WHEN 'koala_chats_update' THEN p.polcmd='w'
          WHEN 'koala_chats_delete' THEN p.polcmd='d'
          ELSE false END) AS restrictive
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname
  LOOP
    access_needed := rel.cols && access_cols;
    direct_chat := 'threadId'=ANY(rel.cols);
    source_chat := 'sourceThreadId'=ANY(rel.cols);
    -- bot_email_messages.messageId is an RFC mail header. A pruned nonce refers to a
    -- deliberately deleted message. Neither is a live parent for row visibility.
    parent_chat := rel.name NOT IN ('bot_email_messages','pruned_message_nonces') AND rel.cols && parent_cols;

    -- These individual predicates have dedicated migrations (deleted agents,
    -- historic metadata, artifact families or fork-owned provenance). Preserve
    -- their distinct SELECT/ALL and WITH CHECK semantics. Other policy families
    -- on the same relation are still discovered from the columns below.
    internal_chat := starts_with(rel.name,'koala_chats_') OR rel.name='koala_chats';
    dedicated_chat := rel.name IN ('koala_chats','koala_chats_artifacts','koala_chats_changes',
      'koala_chats_exits','koala_chats_reads','koala_chats_response_features',
      'koala_chats_run_features','koala_chats_shares','koala_chats_summaries');
    origin_table := rel.name IN ('koala_use_origins','koala_use_wake_origins');
    custom_access := dedicated_chat OR origin_table OR rel.name IN (
      'bots','threads','chat_groups','artifacts','events','messages','ticket_comments',
      'payments','purchases','feedback_reports','usage_records','bot_email_sends',
      'attempts','page_versions','messaging_channel_members','external_messages','agent_connections',
      'memory_revisions','koala_access_memory_folders','koala_memory_receipts',
      'koala_use_file_cleanup','koala_use_file_writes');
    custom_read := dedicated_chat OR origin_table OR rel.name IN (
      'threads','artifacts','events','memory_revisions','feedback_reports','payments','purchases');
    custom_write := origin_table OR rel.name IN ('threads','artifacts','thread_reads');
    direct_chat := direct_chat OR rel.name IN ('threads','artifacts');
    chat_needed := direct_chat OR source_chat OR parent_chat;
    access_needed := access_needed OR custom_access;
    -- Events use their payload-aware visibility rule; provenance tables installed
    -- later use a single system/private read rule in place of parent/source rules.
    parent_chat := parent_chat AND rel.name<>'events' AND NOT origin_table;
    expected := ARRAY[]::text[];
    IF access_needed THEN expected:=expected||ARRAY['koala_access_visibility']; END IF;
    IF direct_chat OR (source_chat AND NOT parent_chat) THEN
      expected:=expected||ARRAY['koala_chats_visibility'];
    END IF;
    IF source_chat AND NOT origin_table THEN expected:=expected||ARRAY['koala_chats_source_visibility']; END IF;
    IF parent_chat THEN expected:=expected||ARRAY['koala_chats_parent_visibility']; END IF;
    IF chat_needed THEN
      expected:=expected||ARRAY['koala_chats_update','koala_chats_delete'];
      IF rel.name<>'threads' THEN expected:=expected||ARRAY['koala_chats_insert']; END IF;
    END IF;
    IF cardinality(expected)=0 THEN CONTINUE; END IF;
    -- A newly added second bot, run or message reference can leave every policy
    -- name intact. PostgreSQL records the local column dependencies of each
    -- predicate. Check those as well, without parsing pg_get_expr() output.
    IF rel.secured AND expected <@ rel.restrictive AND NOT rel.name=ANY(changed_tables)
      AND NOT EXISTS (
        SELECT 1 FROM pg_attribute a
        CROSS JOIN LATERAL (VALUES
          ('koala_access_visibility', access_needed AND NOT custom_access AND
            (a.attname=ANY(access_cols) OR a.attname='groupId')),
          ('koala_chats_parent_visibility', parent_chat AND a.attname=ANY(parent_cols)
            AND NOT (rel.name='messages' AND a.attname='runId')),
          ('koala_chats_visibility',direct_chat AND NOT internal_chat AND NOT custom_read AND a.attname='createdAt'),
          ('koala_chats_update',chat_needed AND NOT custom_write AND NOT internal_chat
            AND (a.attname IN ('threadId','sourceThreadId') OR
              (rel.name NOT IN ('bot_email_messages','pruned_message_nonces') AND a.attname=ANY(parent_cols)))
            AND NOT (rel.name='messages' AND a.attname='runId'))
        ) required(policy,needed)
        WHERE a.attrelid=rel.oid AND a.attnum>0 AND NOT a.attisdropped AND required.needed
          AND NOT EXISTS (
            SELECT 1 FROM pg_policy p JOIN pg_depend d ON d.classid='pg_policy'::regclass AND d.objid=p.oid
            WHERE p.polrelid=rel.oid AND p.polname=required.policy AND d.refclassid='pg_class'::regclass
              AND d.refobjid=rel.oid AND d.refobjsubid=a.attnum)
      ) THEN
      CONTINUE;
    END IF;

    access_sql:='true'; tenant_refs:='true'; parent_sql:='true'; write_sql:='true';
    FOREACH col IN ARRAY rel.cols LOOP
      IF rel.name='messages' AND col='runId' THEN CONTINUE; END IF;
      IF col='threadId' THEN
        access_sql:=access_sql||format(' AND (%1$I IS NULL OR %1$I IN (SELECT koala_chats_readable_threads()))',col);
        tenant_refs:=tenant_refs||format(' AND (%1$I IS NULL OR EXISTS (SELECT 1 FROM threads t WHERE t.id=%2$I.%1$I))',col,rel.name);
      ELSIF col='groupId' OR col=ANY(access_cols) THEN
        direct_sql:=format(' AND (%1$I IS NULL OR %1$I IN (SELECT %2$I()))',col,
          CASE WHEN col='groupId' THEN 'koala_visible_groups' ELSE 'koala_visible_bots' END);
        access_sql:=access_sql||direct_sql;
        tenant_refs:=tenant_refs||direct_sql;
      END IF;
      IF col IN ('threadId','sourceThreadId') THEN
        write_sql:=write_sql||format(' AND (%1$I IS NULL OR %1$I IN (SELECT koala_chats_writable_threads()))',col);
      ELSIF rel.name NOT IN ('bot_email_messages','pruned_message_nonces') AND col=ANY(parent_cols) THEN
        parent_sql:=parent_sql||format(' AND (%1$I IS NULL OR EXISTS (SELECT 1 FROM %2$I parent WHERE parent.id=%3$I.%1$I OFFSET 0))',
          col,CASE WHEN col='runId' THEN 'runs' ELSE 'messages' END,rel.name);
        write_sql:=write_sql||format(' AND (%1$I IS NULL OR EXISTS (SELECT 1 FROM %2$I parent WHERE parent.id=%3$I.%1$I AND parent."threadId" IN (SELECT koala_chats_writable_threads())))',
          col,CASE WHEN col='runId' THEN 'runs' ELSE 'messages' END,rel.name);
      END IF;
    END LOOP;
    tenant_sql:=format('NULLIF(current_setting(''app.user_id'',true),'''') IS NOT NULL AND NULLIF(current_setting(''app.space_id'',true),'''') IS NOT NULL AND (%s)',tenant_refs);
    IF rel.name='bot_email_addresses' THEN tenant_sql:=tenant_sql||' AND "botId" IS NOT NULL'; END IF;
    IF direct_chat THEN
      access_sql:=format('(%s) OR "threadId" IN (SELECT koala_chats_own_threads())',access_sql);
    END IF;
    source_sql:='"sourceThreadId" IS NULL OR "sourceThreadId" IN (SELECT koala_chats_readable_threads())';
    direct_sql:=CASE
      WHEN NOT direct_chat THEN source_sql
      WHEN NOT internal_chat AND 'createdAt'=ANY(rel.cols) THEN '"threadId" IS NULL OR "createdAt">=((SELECT koala_chats_read_windows())->>"threadId")::timestamp'
      ELSE '"threadId" IS NULL OR "threadId" IN (SELECT koala_chats_readable_threads())' END;
    IF internal_chat THEN write_sql:='false'; END IF;
    IF rel.name='feedback_reports' THEN
      parent_sql:=format('(%s) OR "threadId" IN (SELECT koala_chats_orphan_threads())',parent_sql);
    END IF;
    write_sql:=format('%s OR (%s)',bypass,write_sql);

    IF NOT rel.secured THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',rel.name);
    END IF;
    -- Retain upstream permissive policies. Only a table newly brought under access
    -- RLS receives the original system/tenant pair; chat-only tables stay deny-by-default.
    FOR rule IN SELECT * FROM (VALUES
      ('koala_access_system','ALL',bypass,NULL, false, access_needed AND NOT rel.secured AND rel.no_policies),
      ('koala_access_tenant','ALL',tenant_sql,NULL, false, access_needed AND (
          (NOT rel.secured AND rel.no_policies) OR EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=rel.oid AND polname='koala_access_tenant'))),
      ('koala_access_visibility','ALL',format('%s OR (%s)',bypass,access_sql),NULL, true,access_needed),
      ('koala_chats_visibility','ALL',format('%s OR (%s)',bypass,direct_sql),NULL, true,direct_chat OR (source_chat AND NOT parent_chat)),
      ('koala_chats_source_visibility','ALL',format('%s OR (%s)',bypass,source_sql),NULL, true,source_chat AND NOT origin_table),
      ('koala_chats_parent_visibility','ALL',format('%s OR (%s)',bypass,parent_sql),NULL, true,parent_chat),
      ('koala_chats_update','UPDATE',write_sql,write_sql,true,chat_needed),
      ('koala_chats_delete','DELETE',write_sql,NULL,true,chat_needed),
      ('koala_chats_insert','INSERT',NULL,write_sql,true,chat_needed AND rel.name<>'threads')
    ) AS rules(name,command,using_sql,check_sql,restrictive,needed) WHERE needed LOOP
      IF (custom_access AND rule.name IN ('koala_access_system','koala_access_tenant','koala_access_visibility'))
        OR (custom_read AND rule.name='koala_chats_visibility')
        OR (custom_write AND rule.name IN ('koala_chats_insert','koala_chats_update','koala_chats_delete')) THEN
        -- Missing dedicated rules require their original table-specific DDL.
        IF rule.restrictive AND NOT rule.name=ANY(rel.restrictive) THEN
          RAISE EXCEPTION 'Missing dedicated Koala policy %.%', rel.name,rule.name;
        END IF;
        CONTINUE;
      END IF;
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',rule.name,rel.name);
      EXECUTE format('CREATE POLICY %I ON public.%I AS %s FOR %s%s%s',
        rule.name,rel.name,CASE WHEN rule.restrictive THEN 'RESTRICTIVE' ELSE 'PERMISSIVE' END,
        rule.command,CASE WHEN rule.using_sql IS NULL THEN '' ELSE format(' USING (%s)',rule.using_sql) END,
        CASE WHEN rule.check_sql IS NULL THEN '' ELSE format(' WITH CHECK (%s)',rule.check_sql) END);
    END LOOP;
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.koala_refresh_barriers(text[]) FROM PUBLIC;
-- The earlier generic scan may have treated the deleted message as a live parent.
DROP POLICY IF EXISTS koala_chats_parent_visibility ON public.pruned_message_nonces;
SELECT public.koala_refresh_barriers(ARRAY['pruned_message_nonces']);
COMMIT;
