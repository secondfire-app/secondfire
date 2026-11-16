-- Koala fork: activity audiences, bounded oversight and indexed parent lookups.
BEGIN;
CREATE INDEX IF NOT EXISTS koala_chats_message_history_idx ON messages("threadId","createdAt");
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
    SELECT a.bot_id,a.access FROM person p CROSS JOIN LATERAL public.koala_effective_bot_access_rows(p.id,
      ARRAY(SELECT DISTINCT t."botId" FROM public.threads t JOIN membership m ON m."spaceId"=t."spaceId" WHERE t."botId" IS NOT NULL),true) a
  ), shared AS MATERIALIZED (
    SELECT DISTINCT s."threadId" FROM public.koala_chats_shares s JOIN membership m ON m."spaceId"=s."spaceId"
    WHERE s.recipient='everyone' OR s."userId"=m.id OR s."teamId" IN (
      SELECT tm."teamId" FROM public.koala_access_team_members tm JOIN person p ON p.id=tm."userId")
  ), exits AS MATERIALIZED (
    SELECT e."threadId" FROM public.koala_chats_exits e JOIN person p ON p.id=e."userId"
  ), candidates AS MATERIALIZED (
    SELECT t.id,c."ownerUserId"=m.id AND c.kind='personal' AS owned,
      COALESCE(a.access->>'level'<>'hidden',false) AS visible,
      c.kind,c."threadId" IS NULL AS unmanaged,m.since,
      t.id IN (SELECT "threadId" FROM exits) AS exited,
      t.id IN (SELECT "threadId" FROM shared) AS shared,
      a.access->>'level'='full' OR COALESCE((a.access->'boundaries'->>'activity')::boolean,false) AS activity,
      CASE WHEN t."botId" IS NULL THEN public.koala_can_see_thread(t.id,m.id) ELSE false END AS other_visible
    FROM public.threads t JOIN membership m ON m."spaceId"=t."spaceId" AND m.role IS NOT NULL
    LEFT JOIN public.koala_chats c ON c."threadId"=t.id LEFT JOIN access a ON a.bot_id=t."botId"
    WHERE t."isPrimary" OR c."threadId" IS NOT NULL
  ), rights AS (
    SELECT id,COALESCE(owned,false) OR (visible AND kind='primary' AND activity)
      OR (NOT exited AND ((visible AND (kind='personal' AND shared OR unmanaged)) OR other_visible)) AS history_allowed,
      NOT exited AND visible AND since IS NOT NULL AND kind='personal' AS private,
      visible OR other_visible AS agent_visible,since FROM candidates
  ) SELECT id,history_allowed,history_allowed AND agent_visible FROM rights
    WHERE history_allowed OR (private AND EXISTS (
      SELECT 1 FROM public.messages m WHERE m."threadId"=rights.id AND m."createdAt">=rights.since))
$$;
CREATE OR REPLACE FUNCTION koala_chats_read_windows() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
  SELECT COALESCE(jsonb_object_agg(a.thread_id,CASE WHEN a.full_history THEN '-infinity'
    ELSE (SELECT public.koala_chats_privacy_since(NULLIF(current_setting('app.space_id',true),'')))::text END),'{}'::jsonb)
  FROM public.koala_chats_access_rows() a
$$;
REVOKE ALL ON FUNCTION koala_chats_read_windows() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_read_windows() TO rakazo_app;
-- A lookup in one statement-wide map replaces repeated resolution of readable/full-history sets.
DO $$ DECLARE entry RECORD;
BEGIN
  FOR entry IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r' AND c.relname NOT LIKE 'koala_chats%'
      AND c.relname NOT IN ('payments','purchases','feedback_reports')
      AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='threadId')
      AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='createdAt')
  LOOP
    EXECUTE format('ALTER POLICY koala_chats_visibility ON %I USING ((SELECT app_rls_bypass()) OR "threadId" IS NULL OR "createdAt">=((SELECT koala_chats_read_windows())->>"threadId")::timestamp)',entry.relname);
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION koala_chats_own_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c."threadId" FROM public.koala_chats c WHERE c."spaceId"=NULLIF(current_setting('app.space_id',true),'')
    AND c."ownerUserId"=NULLIF(current_setting('app.user_id',true),'') AND c.kind='personal'
    AND public.koala_company_role(c."spaceId") IS NOT NULL
$$;
CREATE OR REPLACE FUNCTION koala_chats_thread_space(target_thread TEXT,target_user TEXT DEFAULT NULL) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT t."spaceId" FROM public.threads t JOIN public.koala_chats_access_rows(target_user) a ON a.thread_id=t.id
  WHERE t.id=target_thread
$$;
CREATE OR REPLACE FUNCTION koala_chats_lock_thread(target_thread TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT (public.app_rls_bypass() OR public.koala_can_read_thread(target_thread)) THEN
    RAISE EXCEPTION 'Thread not found' USING ERRCODE='42501';
  END IF;
  PERFORM id FROM public.threads WHERE id=target_thread FOR SHARE;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION koala_chats_thread_space(TEXT,TEXT),koala_chats_lock_thread(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_thread_space(TEXT,TEXT),koala_chats_lock_thread(TEXT) TO rakazo_app;

-- The raw thread contains old sequence counters and derived metadata. Oversight uses the
-- redacted service projection and dated child rows, never this raw record.
DROP POLICY IF EXISTS koala_chats_thread_metadata ON threads;
CREATE POLICY koala_chats_thread_metadata ON threads AS RESTRICTIVE FOR SELECT USING (
  (SELECT app_rls_bypass()) OR id IN (SELECT koala_chats_full_history_threads())
  OR ("isPrimary" AND "botId" IN (SELECT koala_chats_activity_bots()))
  OR ("isPrimary" AND "botId" IS NULL AND koala_thread_targets_visible("botId","helperBotId","groupId","externalConversationId"))
);

-- Keep the stage-one bot/group conditions, but do not ask the raw thread's metadata policy
-- to authorize dated children. The readable set already enforces the complete chat boundary.
DO $$ DECLARE entry RECORD; predicate TEXT;
BEGIN
  FOR entry IN SELECT p.polrelid,p.polname,pg_get_expr(p.polqual,p.polrelid) AS expression
    FROM pg_policy p WHERE p.polname='koala_access_visibility'
  LOOP
    predicate:=regexp_replace(entry.expression,
      'EXISTS \( SELECT 1\s+FROM threads t\s+WHERE \(t.id = ([a-z_]+\."threadId")\)\)',
      '\1 IN (SELECT koala_chats_readable_threads())','g');
    IF predicate<>entry.expression THEN
      EXECUTE format('ALTER POLICY %I ON %s USING (%s)',entry.polname,entry.polrelid::regclass,predicate);
    END IF;
  END LOOP;
END $$;

-- Parent identifiers are primary-key probes. Global parent scans scale with every chat
-- instead of the one requested by the event cursor or attachment list.
DO $$ DECLARE entry RECORD; col TEXT; predicate TEXT;
BEGIN
  FOR entry IN SELECT c.relname AS name,c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname<>'bot_email_messages'
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped
        AND a.attname IN ('messageId','sourceMessageId','threadMessageId','runId'))
  LOOP
    predicate:='true';
    FOR col IN SELECT a.attname FROM pg_attribute a WHERE a.attrelid=entry.oid AND NOT a.attisdropped
      AND a.attname IN ('messageId','sourceMessageId','threadMessageId','runId')
    LOOP
      IF entry.name='messages' AND col='runId' THEN CONTINUE; END IF;
      predicate:=predicate||format(' AND (%1$I IS NULL OR EXISTS(SELECT 1 FROM %2$I parent WHERE parent.id=%3$I.%1$I OFFSET 0))',
        col,CASE WHEN col='runId' THEN 'runs' ELSE 'messages' END,entry.name);
    END LOOP;
    IF entry.name='feedback_reports' THEN
      predicate:='('||predicate||') OR "threadId" IN (SELECT koala_chats_orphan_threads())';
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_parent_visibility ON %I',entry.name);
    EXECUTE format('CREATE POLICY koala_chats_parent_visibility ON %I AS RESTRICTIVE USING ((SELECT app_rls_bypass()) OR (%s))',entry.name,predicate);
  END LOOP;
END $$;
-- Extracting a key from JSONB never raises an error or examines another row. Marking this
-- operation leakproof lets PostgreSQL use the parent's primary key through its RLS barrier.
CREATE OR REPLACE FUNCTION koala_chats_event_message(payload JSONB) RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE LEAKPROOF COST 1 SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN RETURN payload->>'messageId'; END $$;
REVOKE ALL ON FUNCTION koala_chats_event_message(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_event_message(JSONB) TO rakazo_app;
DROP POLICY IF EXISTS koala_chats_event_message_visibility ON events;
CREATE POLICY koala_chats_event_message_visibility ON events AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR payload->>'messageId' IS NULL
  OR EXISTS (SELECT 1 FROM messages parent WHERE parent.id=koala_chats_event_message(events.payload) OFFSET 0)
);

CREATE OR REPLACE FUNCTION koala_chats_readable_artifacts() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp
SET jit=off SET plan_cache_mode=force_custom_plan AS $$
  WITH access AS MATERIALIZED (SELECT * FROM public.koala_chats_access_rows()),
  cutoff AS MATERIALIZED (SELECT public.koala_chats_privacy_since(NULLIF(current_setting('app.space_id',true),'')) AS at),
  permitted AS MATERIALIZED (
    SELECT c."artifactId" FROM public.koala_chats_artifacts c JOIN access r ON r.thread_id=c."threadId"
    CROSS JOIN cutoff LEFT JOIN public.messages m ON m.id=c."messageId"
    WHERE r.full_history OR (c."createdAt">=cutoff.at AND (c."messageId" IS NULL OR m."createdAt">=cutoff.at))
  )
  SELECT a.id FROM public.artifacts a WHERE a."spaceId"=NULLIF(current_setting('app.space_id',true),'')
    AND (SELECT public.koala_company_role(NULLIF(current_setting('app.space_id',true),''))) IS NOT NULL
    AND (a.id IN (SELECT "artifactId" FROM permitted)
      OR NOT EXISTS (SELECT 1 FROM public.koala_chats_artifacts c WHERE c."artifactId"=a.id))
$$;
CREATE OR REPLACE FUNCTION koala_chats_own_artifacts() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp AS $$
  WITH owned AS MATERIALIZED (SELECT public.koala_chats_own_threads() AS id)
  SELECT c."artifactId" FROM public.koala_chats_artifacts c WHERE c."threadId" IN (SELECT id FROM owned)
  UNION SELECT a.id FROM public.artifacts a JOIN public.runs r ON r.id=a."runId" WHERE r."threadId" IN (SELECT id FROM owned)
$$;
CREATE OR REPLACE FUNCTION koala_chats_writable_artifacts() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp AS $$
  WITH writable AS MATERIALIZED (SELECT public.koala_chats_writable_threads() AS id)
  SELECT a.id FROM public.artifacts a WHERE a."spaceId"=NULLIF(current_setting('app.space_id',true),'')
    AND (SELECT public.koala_company_role(NULLIF(current_setting('app.space_id',true),''))) IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.koala_chats_artifacts c WHERE c."artifactId"=a.id
      AND c."threadId" NOT IN (SELECT id FROM writable))
    AND (a."runId" IS NULL OR EXISTS (SELECT 1 FROM public.runs r WHERE r.id=a."runId"
      AND r."threadId" IN (SELECT id FROM writable)))
$$;
REVOKE ALL ON FUNCTION koala_chats_own_artifacts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_own_artifacts() TO rakazo_app;
REVOKE ALL ON FUNCTION koala_chats_writable_artifacts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_writable_artifacts() TO rakazo_app;
CREATE OR REPLACE FUNCTION koala_chats_can_write_artifact_family(target_artifact TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH anchor AS (SELECT COALESCE("rootArtifactId",id) AS id FROM public.artifacts
    WHERE id=target_artifact AND "spaceId"=NULLIF(current_setting('app.space_id',true),'')),
    writable AS MATERIALIZED (SELECT public.koala_chats_writable_artifacts() AS id)
  SELECT EXISTS(SELECT 1 FROM anchor) AND NOT EXISTS (
    SELECT 1 FROM public.artifacts a JOIN anchor root ON a.id=root.id OR a."rootArtifactId"=root.id
    WHERE a.id NOT IN (SELECT id FROM writable))
$$;
REVOKE ALL ON FUNCTION koala_chats_can_write_artifact_family(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_can_write_artifact_family(TEXT) TO rakazo_app;
ALTER POLICY koala_access_visibility ON artifacts USING (
  (SELECT app_rls_bypass()) OR (("botId" IS NULL OR "botId" IN (SELECT koala_visible_bots()))
    AND ("groupId" IS NULL OR "groupId" IN (SELECT koala_visible_groups())))
  OR id IN (SELECT koala_chats_own_artifacts())
);

-- Every direct or indirect chat reference gets a write boundary, including artifacts whose
-- provenance exists only in the fork link table. Fork ownership/audit tables remain system-only.
DO $$ DECLARE entry RECORD; col TEXT; predicate TEXT;
BEGIN
  FOR entry IN SELECT c.relname AS name,c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname<>'bot_email_messages'
      AND (c.relname IN ('threads','artifacts') OR EXISTS (SELECT 1 FROM pg_attribute a
        WHERE a.attrelid=c.oid AND NOT a.attisdropped
          AND a.attname IN ('threadId','sourceThreadId','messageId','sourceMessageId','threadMessageId','runId')))
  LOOP
    predicate:='true';
    IF entry.name LIKE 'koala_chats%' THEN predicate:='false';
    ELSE
      IF entry.name='threads' THEN predicate:='id IN (SELECT koala_chats_writable_threads())'; END IF;
      FOR col IN SELECT a.attname FROM pg_attribute a WHERE a.attrelid=entry.oid AND NOT a.attisdropped
        AND a.attname IN ('threadId','sourceThreadId','messageId','sourceMessageId','threadMessageId','runId')
      LOOP
        IF entry.name='messages' AND col='runId' THEN CONTINUE; END IF;
        IF col IN ('threadId','sourceThreadId') THEN
          predicate:=predicate||format(' AND (%1$I IS NULL OR %1$I IN (SELECT koala_chats_writable_threads()))',col);
        ELSE
          predicate:=predicate||format(' AND (%1$I IS NULL OR EXISTS(SELECT 1 FROM %2$I parent WHERE parent.id=%3$I.%1$I AND parent."threadId" IN (SELECT koala_chats_writable_threads())))',
            col,CASE WHEN col='runId' THEN 'runs' ELSE 'messages' END,entry.name);
        END IF;
      END LOOP;
      IF entry.name='artifacts' THEN
        predicate:=predicate||' AND (id NOT IN (SELECT koala_chats_linked_artifacts()) OR id IN (SELECT koala_chats_writable_artifacts()))';
      END IF;
      -- Per-person read state is not permission to edit chat content.
      IF entry.name='thread_reads' THEN
        predicate:='"userId"=NULLIF(current_setting(''app.user_id'',true),'''') AND "threadId" IN (SELECT koala_chats_full_history_threads())';
      END IF;
    END IF;
    predicate:='(SELECT app_rls_bypass()) OR ('||predicate||')';
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_update ON %I',entry.name);
    EXECUTE format('CREATE POLICY koala_chats_update ON %I AS RESTRICTIVE FOR UPDATE USING (%s) WITH CHECK (%s)',entry.name,predicate,predicate);
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_delete ON %I',entry.name);
    EXECUTE format('CREATE POLICY koala_chats_delete ON %I AS RESTRICTIVE FOR DELETE USING (%s)',entry.name,predicate);
    IF entry.name<>'threads' THEN
      EXECUTE format('DROP POLICY IF EXISTS koala_chats_insert ON %I',entry.name);
      EXECUTE format('CREATE POLICY koala_chats_insert ON %I AS RESTRICTIVE FOR INSERT WITH CHECK (%s)',entry.name,predicate);
    END IF;
  END LOOP;
END $$;
ALTER POLICY koala_chats_visibility ON koala_chats_exits USING (
  (SELECT app_rls_bypass()) OR "threadId" IN (SELECT koala_chats_full_history_threads()));
ALTER POLICY koala_chats_visibility ON koala_chats_shares USING (
  (SELECT app_rls_bypass()) OR "threadId" IN (SELECT koala_chats_full_history_threads()));
DO $$ DECLARE entry RECORD;
BEGIN
  FOR entry IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN ('koala_chats_access_rows','koala_chats_read_windows',
      'koala_chats_readable_threads','koala_chats_full_history_threads','koala_chats_own_threads',
      'koala_chats_space_threads','koala_chats_readable_artifacts')
  LOOP EXECUTE format('ALTER FUNCTION %s COST 1',entry.signature); END LOOP;
END $$;
COMMIT;
