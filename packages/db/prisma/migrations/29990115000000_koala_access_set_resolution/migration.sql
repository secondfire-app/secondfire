-- Koala fork: one set-based precedence algorithm, shared by scalar reads and RLS.
BEGIN;
CREATE OR REPLACE FUNCTION koala_effective_bot_access_rows(target_user TEXT, only_bots TEXT[] DEFAULT NULL, include_details BOOLEAN DEFAULT true)
RETURNS TABLE(bot_id TEXT, access JSONB) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp SET jit=off SET plan_cache_mode=force_custom_plan AS $$
BEGIN RETURN QUERY
WITH caller AS MATERIALIZED (
  SELECT COALESCE(target_user,NULLIF(current_setting('app.user_id',true),'')) AS person,
    (SELECT public.app_rls_bypass()) AS bypass
), companies AS MATERIALIZED (
  SELECT m."spaceId", public.koala_company_role(m."spaceId",p.person) AS role
  FROM public.space_members m CROSS JOIN caller p
  WHERE m."userId"=p.person AND (p.bypass OR (
    p.person=NULLIF(current_setting('app.user_id',true),'')
    AND m."spaceId"=NULLIF(current_setting('app.space_id',true),'')))
), selected AS MATERIALIZED (
  SELECT b.id,b."spaceId",c.role FROM public.bots b JOIN companies c ON c."spaceId"=b."spaceId"
  WHERE c.role IS NOT NULL AND (only_bots IS NULL OR b.id=ANY(only_bots))
), teams AS MATERIALIZED (
  SELECT m."teamId" FROM public.koala_access_team_members m CROSS JOIN caller p WHERE m."userId"=p.person
), eligible AS NOT MATERIALIZED (
  SELECT g."botId",g.level,
    CASE WHEN include_details THEN g.id END AS id,
    CASE WHEN include_details THEN g.recipient END AS recipient,
    CASE WHEN include_details THEN g."teamId" END AS "teamId",
    CASE WHEN include_details THEN g."userId" END AS "userId",
    CASE WHEN include_details THEN g."boundaryId" END AS "boundaryId",
    CASE WHEN include_details THEN g."decidedByUserId" END AS "decidedByUserId",
    CASE WHEN include_details THEN g."decidedByName" END AS "decidedByName",
    CASE WHEN include_details THEN COALESCE(b.boundaries,g."ownBoundaries") END AS limits,
    b.name AS "boundaryName", CASE g.recipient WHEN 'user' THEN 3 WHEN 'team' THEN 2 ELSE 1 END AS priority
  FROM public.koala_access_grants g JOIN selected s ON s.id=g."botId" AND s."spaceId"=g."spaceId"
  LEFT JOIN public.koala_access_boundaries b ON include_details AND b.id=g."boundaryId" AND b."spaceId"=g."spaceId"
  CROSS JOIN caller p
  WHERE s.role NOT IN ('owner','companyAdmin') AND (g.recipient='everyone'
    OR (g.recipient='user' AND g."userId"=p.person)
    OR (g.recipient='team' AND g."teamId" IN (SELECT "teamId" FROM teams)))
), priorities AS (
  -- Three levels fit below the next recipient priority, so one aggregate selects both.
  SELECT "botId",max(priority*3+CASE level WHEN 'full' THEN 2 WHEN 'limited' THEN 1 ELSE 0 END) AS decision
  FROM eligible GROUP BY "botId"
), faculties AS (
  SELECT e."botId",max(CASE e.level WHEN 'full' THEN 2 WHEN 'limited' THEN 1 ELSE 0 END) AS level,
    bool_or(limits->>'mode'='act') FILTER (WHERE include_details AND e.level='limited') AS act,
    bool_or(limits->>'mode'='act' AND (limits->>'email')::boolean) FILTER (WHERE include_details AND e.level='limited') AS email,
    bool_or(limits->>'mode'='act' AND (limits->>'files')::boolean) FILTER (WHERE include_details AND e.level='limited') AS files,
    bool_or(limits->>'mode'='act' AND (limits->>'computer')::boolean AND (limits->>'email')::boolean AND (limits->>'files')::boolean) FILTER (WHERE include_details AND e.level='limited') AS computer,
    bool_or((limits->>'instructions')::boolean) FILTER (WHERE include_details AND e.level='limited') AS instructions,
    bool_or((limits->>'memory')::boolean) FILTER (WHERE include_details AND e.level='limited') AS memory,
    bool_or((limits->>'activity')::boolean) FILTER (WHERE include_details AND e.level='limited') AS activity,
    jsonb_agg(jsonb_build_object('id',e.id,'recipient',e.recipient,'teamId',e."teamId",'userId',e."userId",
      'level',e.level,'boundaryId',e."boundaryId",'boundaryName',e."boundaryName",
      'decidedByUserId',e."decidedByUserId",'decidedByName',e."decidedByName")) FILTER (WHERE include_details) AS sources
  FROM eligible e JOIN priorities p ON p."botId"=e."botId" AND p.decision/3=e.priority WHERE include_details GROUP BY e."botId"
), resolved AS (
  SELECT s.*,f.*, CASE WHEN s.role IN ('owner','companyAdmin') THEN 2 ELSE COALESCE(p.decision%3,0) END AS final_level
  FROM selected s LEFT JOIN priorities p ON p."botId"=s.id LEFT JOIN faculties f ON include_details AND f."botId"=s.id
)
SELECT id, CASE WHEN NOT include_details THEN jsonb_build_object('level',CASE final_level WHEN 2 THEN 'full' WHEN 1 THEN 'limited' ELSE 'hidden' END)
  WHEN final_level=0 THEN '{"level":"hidden","boundaries":{"mode":"respond","email":false,"files":false,"computer":false,"instructions":false,"memory":false,"activity":false},"sources":[],"reason":"none"}'::jsonb
  ELSE jsonb_build_object('level',CASE final_level WHEN 2 THEN 'full' ELSE 'limited' END,
    'boundaries',jsonb_build_object('mode',CASE WHEN final_level=2 OR COALESCE(act,false) THEN 'act' ELSE 'respond' END,
      'email',final_level=2 OR COALESCE(email,false),'files',final_level=2 OR COALESCE(files,false),
      'computer',final_level=2 OR COALESCE(computer,false),'instructions',final_level=2 OR COALESCE(instructions,false),
      'memory',final_level=2 OR COALESCE(memory,false),'activity',final_level=2 OR COALESCE(activity,false)),
    'sources',COALESCE((SELECT jsonb_agg(value ORDER BY value->>'id') FROM jsonb_array_elements(sources)),'[]'::jsonb),'reason',CASE WHEN role IN ('owner','companyAdmin') THEN role ELSE 'grant' END)
  END FROM resolved;
END $$;
CREATE OR REPLACE FUNCTION koala_effective_bot_access(target_bot TEXT, target_user TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE((SELECT access FROM public.koala_effective_bot_access_rows(target_user,ARRAY[target_bot])),
    '{"level":"hidden","boundaries":{"mode":"respond","email":false,"files":false,"computer":false,"instructions":false,"memory":false,"activity":false},"sources":[],"reason":"none"}'::jsonb)
$$;
CREATE OR REPLACE FUNCTION koala_visible_bots() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 200 SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT bot_id FROM public.koala_effective_bot_access_rows(NULL,NULL,false) WHERE access->>'level'<>'hidden'
$$;
CREATE OR REPLACE FUNCTION koala_managed_spaces() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 10 SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT m."spaceId" FROM public.space_members m WHERE m."userId"=NULLIF(current_setting('app.user_id',true),'')
    AND public.koala_company_role(m."spaceId") IN ('owner','companyAdmin')
$$;
REVOKE ALL ON FUNCTION koala_effective_bot_access_rows(TEXT,TEXT[],BOOLEAN),koala_visible_bots(),koala_managed_spaces() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_effective_bot_access_rows(TEXT,TEXT[],BOOLEAN),koala_visible_bots(),koala_managed_spaces() TO rakazo_app;

CREATE OR REPLACE FUNCTION koala_visible_groups() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT g.id FROM public.chat_groups g WHERE public.koala_company_role(g."spaceId") IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.chat_group_members m WHERE m."groupId"=g.id
      AND m."botId" NOT IN (SELECT public.koala_visible_bots()))
$$;
CREATE OR REPLACE FUNCTION koala_visible_external_conversations() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.id FROM public.external_conversations c WHERE c."botId" IN (SELECT public.koala_visible_bots())
$$;
REVOKE ALL ON FUNCTION koala_visible_groups(),koala_visible_external_conversations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_visible_groups(),koala_visible_external_conversations() TO rakazo_app;
CREATE OR REPLACE FUNCTION koala_can_see_deleted_message(target_bot TEXT,target_thread TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.threads t WHERE t.id=target_thread
    AND public.koala_can_see_deleted_bot(target_bot,t."spaceId"))
$$;
REVOKE ALL ON FUNCTION koala_can_see_deleted_message(TEXT,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_can_see_deleted_message(TEXT,TEXT) TO rakazo_app;
DO $$
DECLARE entry RECORD; col TEXT; predicate TEXT; orphan TEXT;
BEGIN
  FOR entry IN SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r' AND c.relname NOT IN ('koala_memory_receipts','koala_access_memory_folders')
    AND (c.relname='bots' OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped
      AND a.attname IN ('botId','threadId','helperBotId','assigneeBotId','createdByBotId','authorBotId')))
  LOOP
    predicate:='true';
    IF entry.name='bots' THEN predicate:='"spaceId" IN (SELECT koala_managed_spaces()) OR id IN (SELECT koala_visible_bots())';
    ELSE
      FOR col IN SELECT a.attname FROM pg_attribute a WHERE a.attrelid=entry.name::regclass AND NOT a.attisdropped
        AND a.attname IN ('botId','helperBotId','threadId','groupId','assigneeBotId','createdByBotId','authorBotId')
      LOOP
        IF col='threadId' AND entry.name='messages' THEN CONTINUE;
        ELSIF col='threadId' THEN predicate:=predicate||format(' AND (%I IS NULL OR EXISTS (SELECT 1 FROM threads t WHERE t.id=%I.%I))',col,entry.name,col);
        ELSIF col='groupId' THEN predicate:=predicate||format(' AND (%I IS NULL OR %I IN (SELECT koala_visible_groups()))',col,col);
        ELSE predicate:=predicate||format(' AND (%I IS NULL OR %I IN (SELECT koala_visible_bots()))',col,col);
        END IF;
      END LOOP;
      IF entry.name='threads' THEN
        predicate:=predicate||' AND num_nonnulls("botId","helperBotId","groupId","externalConversationId")>0 AND ("externalConversationId" IS NULL OR "externalConversationId" IN (SELECT koala_visible_external_conversations()))';
      ELSIF entry.name='ticket_comments' THEN
        predicate:=predicate||' AND EXISTS (SELECT 1 FROM tickets t WHERE t.id=ticket_comments."ticketId")';
      ELSIF entry.name='events' THEN
        predicate:='EXISTS (SELECT 1 FROM threads t WHERE t.id=events."threadId") AND ("botId" IN (SELECT koala_visible_bots()) OR ("botId"="threadId" AND "runId" IS NULL AND EXISTS (SELECT 1 FROM threads t WHERE t.id=events."threadId" AND t."groupId" IS NOT NULL)))';
      END IF;
    END IF;
    orphan:=NULL;
    IF entry.name='messages' THEN orphan:='(SELECT koala_can_see_deleted_message("botId","threadId"))';
    ELSIF entry.name IN ('events','usage_records','payments','purchases','feedback_reports') THEN orphan:='(SELECT koala_can_see_deleted_bot("botId","spaceId"))';
    ELSIF entry.name='bot_email_sends' THEN orphan:='(SELECT koala_can_see_deleted_bot("botId"))'; END IF;
    IF orphan IS NOT NULL THEN predicate:='('||predicate||') OR '||orphan; END IF;
    EXECUTE format('ALTER POLICY koala_access_visibility ON %I USING ((SELECT app_rls_bypass()) OR (%s))',entry.name,predicate);
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=entry.name AND policyname='koala_access_tenant') THEN
      EXECUTE format('ALTER POLICY koala_access_tenant ON %I USING (NULLIF(current_setting(''app.user_id'',true),'''') IS NOT NULL AND NULLIF(current_setting(''app.space_id'',true),'''') IS NOT NULL AND (%s)%s)',entry.name,predicate,CASE WHEN entry.name='bot_email_addresses' THEN ' AND "botId" IS NOT NULL' ELSE '' END);
    END IF;
  END LOOP;
END $$;
-- The upstream message policy already inherits thread RLS. Avoid expanding it twice.
DROP POLICY IF EXISTS koala_access_deleted_read ON messages;
DROP POLICY IF EXISTS koala_access_deleted_read ON events;
DROP POLICY IF EXISTS koala_access_deleted_read ON purchases;
DROP POLICY IF EXISTS koala_access_deleted_read ON usage_records;
COMMIT;
