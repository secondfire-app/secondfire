-- Koala fork: canonical chat access and non-correlated row security sets.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_privacy_since(target_space TEXT,target_user TEXT DEFAULT NULL)
RETURNS TIMESTAMP LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH role AS (SELECT public.koala_company_role(target_space,target_user) AS value),
  history AS MATERIALIZED (
    SELECT h."createdAt",h.id,CASE WHEN r.value='owner' THEN h.policy IN ('owner','owner_and_admins')
      WHEN r.value='companyAdmin' THEN h.policy='owner_and_admins' ELSE false END AS allowed
    FROM public.koala_access_privacy_history h CROSS JOIN role r WHERE h."spaceId"=target_space
  ), last_denial AS (SELECT max("createdAt") AS at FROM history WHERE NOT allowed)
  SELECT min(h."createdAt") FROM history h CROSS JOIN last_denial d
  WHERE h.allowed AND (d.at IS NULL OR h."createdAt">d.at)
    AND COALESCE((SELECT allowed FROM history ORDER BY "createdAt" DESC,id DESC LIMIT 1),false)
$$;

CREATE OR REPLACE FUNCTION koala_chats_access_rows(target_user TEXT DEFAULT NULL)
RETURNS TABLE(thread_id TEXT,full_history BOOLEAN,writable BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500
SET search_path=pg_catalog,public,pg_temp SET jit=off SET plan_cache_mode=force_custom_plan AS $$
  WITH person AS MATERIALIZED (
    SELECT COALESCE(target_user,NULLIF(current_setting('app.user_id',true),'')) AS id
    WHERE (SELECT public.app_rls_bypass()) OR target_user IS NULL OR target_user=NULLIF(current_setting('app.user_id',true),'')
  ), membership AS MATERIALIZED (
    SELECT m."spaceId",p.id,public.koala_company_role(m."spaceId",p.id) AS role,
      public.koala_chats_privacy_since(m."spaceId",p.id) AS since
    FROM public.space_members m JOIN person p ON p.id=m."userId"
    WHERE (SELECT public.app_rls_bypass()) OR m."spaceId"=NULLIF(current_setting('app.space_id',true),'')
  ), access AS MATERIALIZED (
    -- Resolve only agents that actually have a conversation in this scope. Detailed grant
    -- provenance is not needed to decide whether a personal conversation is visible.
    SELECT a.bot_id,a.access FROM person p CROSS JOIN LATERAL public.koala_effective_bot_access_rows(p.id,
      ARRAY(SELECT DISTINCT t."botId" FROM public.threads t JOIN membership m ON m."spaceId"=t."spaceId" WHERE t."botId" IS NOT NULL),false) a
  ), candidates AS (
    SELECT t.id,c."ownerUserId"=m.id AND (c.kind='personal' OR c."isLegacy") AS owned,
      COALESCE(a.access->>'level'<>'hidden',false) AS visible,
      c.kind,c."isLegacy",c."threadId" IS NULL AS unmanaged,
      EXISTS (SELECT 1 FROM public.koala_chats_exits e WHERE e."threadId"=t.id AND e."userId"=m.id) AS exited,
      EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId"=t.id AND (
        s.recipient='everyone' OR s."userId"=m.id OR EXISTS (
          SELECT 1 FROM public.koala_access_team_members tm WHERE tm."teamId"=s."teamId" AND tm."userId"=m.id))) AS shared,
      CASE WHEN a.access->>'level'='full' THEN true
        WHEN c.kind='primary' AND a.access->>'level'='limited'
          THEN COALESCE((public.koala_effective_bot_access(t."botId",m.id)->'boundaries'->>'activity')::boolean,false)
        ELSE false END AS activity,
      m.since IS NOT NULL AS oversight,
      CASE WHEN t."botId" IS NULL THEN public.koala_can_see_thread(t.id,m.id) ELSE false END AS other_visible
    FROM public.threads t JOIN membership m ON m."spaceId"=t."spaceId" AND m.role IS NOT NULL
    LEFT JOIN public.koala_chats c ON c."threadId"=t.id
    LEFT JOIN access a ON a.bot_id=t."botId"
    -- Personal rows without their ownership record fail closed.
    WHERE t."isPrimary" OR c."threadId" IS NOT NULL
  ), rights AS (
    SELECT id,COALESCE(owned,false) OR (NOT exited AND (
      (visible AND (shared OR (kind='primary' AND NOT "isLegacy" AND activity) OR unmanaged)) OR other_visible)) AS history_allowed,
      NOT exited AND visible AND oversight AND (kind='personal' OR "isLegacy") AS private,
      visible OR other_visible AS agent_visible FROM candidates
  ) SELECT id,history_allowed,history_allowed AND agent_visible FROM rights WHERE history_allowed OR private
$$;

CREATE OR REPLACE FUNCTION koala_can_read_thread(target_thread TEXT,target_user TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.koala_chats_access_rows(target_user) WHERE thread_id=target_thread)
$$;
CREATE OR REPLACE FUNCTION koala_can_write_thread(target_thread TEXT,target_user TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.koala_chats_access_rows(target_user) WHERE thread_id=target_thread AND writable)
$$;
CREATE OR REPLACE FUNCTION koala_chats_readable_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT thread_id FROM public.koala_chats_access_rows()
$$;
CREATE OR REPLACE FUNCTION koala_chats_full_history_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT thread_id FROM public.koala_chats_access_rows() WHERE full_history
$$;
CREATE OR REPLACE FUNCTION koala_chats_writable_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT thread_id FROM public.koala_chats_access_rows() WHERE writable
$$;
CREATE OR REPLACE FUNCTION koala_chats_own_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c."threadId" FROM public.koala_chats c WHERE c."spaceId"=NULLIF(current_setting('app.space_id',true),'')
    AND c."ownerUserId"=NULLIF(current_setting('app.user_id',true),'')
    AND (c.kind='personal' OR c."isLegacy")
    AND public.koala_company_role(c."spaceId") IS NOT NULL
$$;

REVOKE ALL ON FUNCTION koala_chats_privacy_since(TEXT,TEXT),koala_chats_access_rows(TEXT),
  koala_can_read_thread(TEXT,TEXT),koala_can_write_thread(TEXT,TEXT),koala_chats_readable_threads(),
  koala_chats_full_history_threads(),koala_chats_writable_threads(),koala_chats_own_threads() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_privacy_since(TEXT,TEXT),koala_chats_access_rows(TEXT),
  koala_can_read_thread(TEXT,TEXT),koala_can_write_thread(TEXT,TEXT),koala_chats_readable_threads(),
  koala_chats_full_history_threads(),koala_chats_writable_threads(),koala_chats_own_threads() TO rakazo_app;

DO $$
DECLARE entry RECORD; table_name TEXT; predicate TEXT; time_predicate TEXT; old_predicate TEXT; col TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['koala_chats','koala_chats_shares','koala_chats_exits','koala_chats_reads',
    'koala_chats_changes','koala_chats_response_features','koala_chats_artifacts','koala_chats_installation'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',table_name);
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_system ON %I',table_name);
    EXECUTE format('CREATE POLICY koala_chats_system ON %I USING ((SELECT app_rls_bypass()))',table_name);
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_tenant ON %I',table_name);
    IF table_name<>'koala_chats_installation' THEN
      predicate:='"threadId" IN (SELECT koala_chats_readable_threads())';
      IF table_name='koala_chats_reads' THEN predicate:='"threadId" IN (SELECT koala_chats_own_threads())'; END IF;
      EXECUTE format('CREATE POLICY koala_chats_tenant ON %I FOR SELECT USING (%s)',table_name,predicate);
      -- Only checked service transactions may change grants, traces and ownership.
      -- A recipient's read permission is never permission to alter sharing.
      EXECUTE format('DROP POLICY IF EXISTS koala_access_visibility ON %I',table_name);
      EXECUTE format('CREATE POLICY koala_access_visibility ON %I AS RESTRICTIVE USING ((SELECT app_rls_bypass()) OR %s)',table_name,predicate);
    END IF;
  END LOOP;

  FOR entry IN SELECT c.relname AS name,c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND (c.relname='threads' OR EXISTS (
      SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped AND a.attname='threadId'))
  LOOP
    col:=CASE WHEN entry.name='threads' THEN 'id' ELSE 'threadId' END;
    predicate:=format('(%1$I IS NULL OR %1$I IN (SELECT koala_chats_readable_threads()))',col);
    IF entry.name NOT IN ('threads','koala_chats','thread_reads','koala_chats_reads','koala_chats_exits','koala_chats_shares')
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=entry.oid AND a.attname='createdAt' AND NOT a.attisdropped) THEN
      -- A company-wide cutoff is an InitPlan, not a per-message access-resolution call.
      time_predicate:=format('(%1$I IS NULL OR %1$I IN (SELECT koala_chats_full_history_threads()) OR ("createdAt">=(SELECT koala_chats_privacy_since(NULLIF(current_setting(''app.space_id'',true),''''))) AND %1$I IN (SELECT koala_chats_readable_threads())))',col);
      predicate:=time_predicate;
    END IF;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',entry.name);
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_visibility ON %I',entry.name);
    EXECUTE format('CREATE POLICY koala_chats_visibility ON %I AS RESTRICTIVE USING ((SELECT app_rls_bypass()) OR (%s))',entry.name,predicate);

    -- The previous hidden-agent barrier remains, except for the owner's retained chat data.
    SELECT pg_get_expr(p.polqual,p.polrelid) INTO old_predicate FROM pg_policy p
      WHERE p.polrelid=entry.oid AND p.polname='koala_access_visibility';
    IF old_predicate IS NOT NULL AND position('koala_chats_own_threads' IN old_predicate)=0 THEN
      old_predicate:=replace(old_predicate,'SELECT app_rls_bypass() AS app_rls_bypass','SELECT false AS bypass_disabled');
      EXECUTE format('ALTER POLICY koala_access_visibility ON %I USING ((SELECT app_rls_bypass()) OR ((%s) OR %I IN (SELECT koala_chats_own_threads())))',entry.name,old_predicate,col);
    END IF;
  END LOOP;

  -- Indirect children inherit the same temporal barrier through their parent message/run.
  -- bot_email_messages.messageId is an RFC Message-ID, not an internal chat reference.
  FOR entry IN SELECT c.relname AS name,c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname<>'bot_email_messages'
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped
        AND a.attname IN ('messageId','sourceMessageId','threadMessageId','runId'))
  LOOP
    predicate:='true';
    FOR col IN SELECT a.attname FROM pg_attribute a WHERE a.attrelid=entry.oid AND NOT a.attisdropped
      AND a.attname IN ('messageId','sourceMessageId','threadMessageId','runId')
    LOOP
      -- Messages' runId is attribution, not a prerequisite: a new reply remains a new message.
      IF entry.name='messages' AND col='runId' THEN CONTINUE; END IF;
      predicate:=predicate||format(' AND (%1$I IS NULL OR %1$I IN (SELECT id FROM %2$I))',col,CASE WHEN col='runId' THEN 'runs' ELSE 'messages' END);
    END LOOP;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',entry.name);
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_parent_visibility ON %I',entry.name);
    EXECUTE format('CREATE POLICY koala_chats_parent_visibility ON %I AS RESTRICTIVE USING ((SELECT app_rls_bypass()) OR (%s))',entry.name,predicate);
  END LOOP;
END $$;

DROP POLICY IF EXISTS koala_chats_message_write ON messages;
CREATE POLICY koala_chats_message_write ON messages AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()) OR "threadId" IN (SELECT koala_chats_writable_threads()));
COMMIT;
