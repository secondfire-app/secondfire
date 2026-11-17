-- Koala fork: maintain the newest message date without probing every chat on every read.
BEGIN;
ALTER TABLE koala_chats ADD COLUMN IF NOT EXISTS "latestMessageAt" TIMESTAMP(3);
UPDATE koala_chats c SET "latestMessageAt"=(SELECT max(m."createdAt") FROM messages m WHERE m."threadId"=c."threadId");
CREATE OR REPLACE FUNCTION koala_chats_latest_message() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET timezone='UTC' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    UPDATE public.koala_chats SET "latestMessageAt"=greatest("latestMessageAt",NEW."createdAt") WHERE "threadId"=NEW."threadId";
  ELSE
    UPDATE public.koala_chats c SET "latestMessageAt"=(SELECT max(m."createdAt") FROM public.messages m WHERE m."threadId"=c."threadId")
    WHERE c."threadId"=OLD."threadId" AND c."latestMessageAt"<=OLD."createdAt";
    IF TG_OP='UPDATE' THEN
      UPDATE public.koala_chats SET "latestMessageAt"=greatest("latestMessageAt",NEW."createdAt") WHERE "threadId"=NEW."threadId";
    END IF;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_chats_latest_message ON messages;
CREATE TRIGGER koala_chats_latest_message AFTER INSERT OR UPDATE OF "threadId","createdAt" OR DELETE ON messages
  FOR EACH ROW EXECUTE FUNCTION koala_chats_latest_message();
REVOKE ALL ON FUNCTION koala_chats_latest_message() FROM PUBLIC;
CREATE OR REPLACE FUNCTION koala_chats_initial_message_date() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  SELECT max("createdAt") INTO NEW."latestMessageAt" FROM public.messages WHERE "threadId"=NEW."threadId";
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_chats_initial_message_date ON koala_chats;
CREATE TRIGGER koala_chats_initial_message_date BEFORE INSERT ON koala_chats FOR EACH ROW EXECUTE FUNCTION koala_chats_initial_message_date();
REVOKE ALL ON FUNCTION koala_chats_initial_message_date() FROM PUBLIC;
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
  ), privileged_bots AS MATERIALIZED (
    SELECT DISTINCT t."botId" FROM public.threads t JOIN membership m ON m."spaceId"=t."spaceId"
    WHERE t."botId" IS NOT NULL AND m.role IN ('owner','companyAdmin')
  ), access AS MATERIALIZED (
    -- Managers have full access by the stage-one company-role rule; no grant expansion is needed.
    SELECT "botId" AS bot_id,jsonb_build_object('level','full','boundaries',jsonb_build_object('activity',true)) AS access FROM privileged_bots
    UNION ALL
    SELECT a.bot_id,a.access FROM person p CROSS JOIN LATERAL public.koala_effective_bot_access_rows(p.id,
      ARRAY(SELECT DISTINCT t."botId" FROM public.threads t JOIN membership m ON m."spaceId"=t."spaceId"
        WHERE t."botId" IS NOT NULL AND m.role NOT IN ('owner','companyAdmin')),true) a
    WHERE EXISTS(SELECT 1 FROM membership WHERE role NOT IN ('owner','companyAdmin'))
  ), shared AS MATERIALIZED (
    SELECT DISTINCT s."threadId" FROM public.koala_chats_shares s JOIN membership m ON m."spaceId"=s."spaceId"
    WHERE s.recipient='everyone' OR s."userId"=m.id OR s."teamId" IN (
      SELECT tm."teamId" FROM public.koala_access_team_members tm JOIN person p ON p.id=tm."userId")
  ), exits AS MATERIALIZED (
    SELECT e."threadId" FROM public.koala_chats_exits e JOIN person p ON p.id=e."userId"
  ), candidates AS MATERIALIZED (
    SELECT t.id,c."ownerUserId"=m.id AND c.kind='personal' AS owned,
      COALESCE(a.access->>'level'<>'hidden',false) AS visible,
      c.kind,c."threadId" IS NULL AS unmanaged,m.since,c."latestMessageAt",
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
      visible OR other_visible AS agent_visible,since,"latestMessageAt" FROM candidates
  ) SELECT id,history_allowed,history_allowed AND agent_visible FROM rights
    WHERE history_allowed OR (private AND "latestMessageAt">=since)
$$;

-- Resolve the history boundary once for the event batch and its distinct parents. Expanding
-- the complete message/run policies inside every event repeats the same company resolver.
CREATE OR REPLACE FUNCTION koala_chats_event_permissions() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER COST 1 SET search_path=pg_catalog,public,pg_temp
SET jit=off SET plan_cache_mode=force_custom_plan AS $$
  WITH access AS MATERIALIZED (SELECT * FROM public.koala_chats_access_rows()),
  cutoff AS MATERIALIZED (SELECT public.koala_chats_privacy_since(NULLIF(current_setting('app.space_id',true),'')) AS at),
  bots AS MATERIALIZED (SELECT public.koala_visible_bots() AS id),
  owned AS MATERIALIZED (SELECT public.koala_chats_own_threads() AS id),
  batch AS MATERIALIZED (SELECT DISTINCT e."runId",e.payload->>'messageId' AS message_id
    FROM public.events e WHERE e."spaceId"=NULLIF(current_setting('app.space_id',true),'')),
  run_ids AS MATERIALIZED (SELECT DISTINCT "runId" AS id FROM batch WHERE "runId" IS NOT NULL),
  message_ids AS MATERIALIZED (SELECT DISTINCT message_id AS id FROM batch WHERE message_id IS NOT NULL),
  allowed_runs AS MATERIALIZED (
    SELECT r.id FROM run_ids requested JOIN public.runs r ON r.id=requested.id
    JOIN access a ON a.thread_id=r."threadId" CROSS JOIN cutoff
    LEFT JOIN public.messages m ON m.id=r."sourceMessageId"
    LEFT JOIN access source ON source.thread_id=m."threadId"
    WHERE (a.full_history OR r."createdAt">=cutoff.at)
      AND (r."botId" IN (SELECT id FROM bots) OR r."threadId" IN (SELECT id FROM owned))
      AND (r."sourceMessageId" IS NULL OR (source.thread_id IS NOT NULL AND (source.full_history OR m."createdAt">=cutoff.at)
        AND (m."botId" IS NULL OR m."botId" IN (SELECT id FROM bots) OR m."threadId" IN (SELECT id FROM owned)
          OR public.koala_can_see_deleted_bot(m."botId"))))
  ), allowed_messages AS MATERIALIZED (
    SELECT m.id FROM message_ids requested JOIN public.messages m ON m.id=requested.id
    JOIN access a ON a.thread_id=m."threadId" CROSS JOIN cutoff
    WHERE (a.full_history OR m."createdAt">=cutoff.at)
      AND (m."botId" IS NULL OR m."botId" IN (SELECT id FROM bots) OR m."threadId" IN (SELECT id FROM owned)
        OR public.koala_can_see_deleted_bot(m."botId"))
  )
  SELECT jsonb_build_object(
    'windows',(SELECT COALESCE(jsonb_object_agg(a.thread_id,CASE WHEN a.full_history THEN '-infinity' ELSE cutoff.at::text END),'{}') FROM access a CROSS JOIN cutoff),
    'runs',(SELECT COALESCE(jsonb_object_agg(id,true),'{}') FROM allowed_runs),
    'messages',(SELECT COALESCE(jsonb_object_agg(id,true),'{}') FROM allowed_messages))
$$;
REVOKE ALL ON FUNCTION koala_chats_event_permissions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_event_permissions() TO rakazo_app;
CREATE OR REPLACE FUNCTION koala_chats_event_allowed(target_thread TEXT,written_at TIMESTAMP,target_run TEXT,target_message TEXT,permissions JSONB)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE PARALLEL SAFE COST 1 AS $$
  SELECT written_at >= (permissions->'windows'->>target_thread)::timestamp
    AND (target_run IS NULL OR permissions->'runs' ? target_run)
    AND (target_message IS NULL OR permissions->'messages' ? target_message)
$$;
-- INSERT RETURNING evaluates its SELECT policy before the new row appears in a stable
-- permissions snapshot. Admission checks the writable chat; INSERT/UPDATE separately check parents.
CREATE OR REPLACE FUNCTION koala_chats_admit_event(target_event TEXT,target_thread TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER COST 1 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT NOT EXISTS(SELECT 1 FROM public.events WHERE id=target_event)
    AND public.koala_can_write_thread(target_thread)
$$;
REVOKE ALL ON FUNCTION koala_chats_admit_event(TEXT,TEXT),koala_chats_event_allowed(TEXT,TIMESTAMP,TEXT,TEXT,JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_admit_event(TEXT,TEXT),koala_chats_event_allowed(TEXT,TIMESTAMP,TEXT,TEXT,JSONB) TO rakazo_app;
-- One statement-wide permissions document includes the date and both parents. The pure
-- predicate only inspects its arguments; callers cannot supply a document to an RLS query.
DROP POLICY IF EXISTS koala_chats_parent_visibility ON events;
DROP POLICY IF EXISTS koala_chats_event_message_visibility ON events;
DROP POLICY IF EXISTS koala_chats_visibility ON events;
CREATE POLICY koala_chats_visibility ON events AS RESTRICTIVE FOR SELECT USING (
  (SELECT app_rls_bypass()) OR koala_chats_event_allowed("threadId","createdAt","runId",payload->>'messageId',(SELECT koala_chats_event_permissions()))
    OR koala_chats_admit_event(id,"threadId"));
DROP POLICY IF EXISTS koala_chats_event_insert_payload ON events;
CREATE POLICY koala_chats_event_insert_payload ON events AS RESTRICTIVE FOR INSERT WITH CHECK (
  (SELECT app_rls_bypass()) OR payload->>'messageId' IS NULL
    OR EXISTS(SELECT 1 FROM messages m WHERE m.id=koala_chats_event_message(events.payload)));
DROP POLICY IF EXISTS koala_chats_event_update_payload ON events;
CREATE POLICY koala_chats_event_update_payload ON events AS RESTRICTIVE FOR UPDATE USING (true) WITH CHECK (
  (SELECT app_rls_bypass()) OR payload->>'messageId' IS NULL
    OR EXISTS(SELECT 1 FROM messages m WHERE m.id=koala_chats_event_message(events.payload)));
DO $$ DECLARE predicate TEXT;
BEGIN
  SELECT pg_get_expr(polqual,polrelid) INTO predicate FROM pg_policy WHERE polrelid='events'::regclass AND polname='koala_access_visibility';
  predicate:=replace(predicate,'("threadId" IN ( SELECT koala_chats_readable_threads() AS koala_chats_readable_threads))','true');
  EXECUTE format('ALTER POLICY koala_access_visibility ON events USING (%s)',predicate);
END $$;
COMMIT;
