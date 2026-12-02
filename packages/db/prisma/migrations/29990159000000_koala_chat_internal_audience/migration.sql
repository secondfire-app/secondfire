-- Koala, decisione del 2 dicembre: «tutti» comprende solo le persone interne.
BEGIN;

-- Check both memberships even when evaluating several readers inside a restricted request.
-- Only the definer functions below can ask about another person.
CREATE FUNCTION koala_chat_internal_recipient(office text, person text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS (
    SELECT 1 FROM public.space_members sm JOIN public.member m ON m."organizationId"=sm."organizationId"
    AND m."userId"=sm."userId" WHERE sm."spaceId"=office AND sm."userId"=person
    AND 'guest' <> ALL(regexp_split_to_array(sm.role, '\s*,\s*')) AND 'guest' <> ALL(regexp_split_to_array(m.role, '\s*,\s*')))
$$;
REVOKE ALL ON FUNCTION koala_chat_internal_recipient(text,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION koala_levels_internal_member(target_space text, target_user text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT (public.app_rls_bypass() OR (target_space=NULLIF(current_setting('app.space_id',true),'')
    AND target_user=NULLIF(current_setting('app.user_id',true),''))) AND public.koala_chat_internal_recipient(target_space,target_user)
$$;

CREATE FUNCTION koala_chat_share_covers(office text, kind text, named text, team text, person text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT CASE WHEN kind='user' THEN named=person
   WHEN kind IN ('everyone','team') THEN public.koala_chat_internal_recipient(office,person)
     AND (kind='everyone' OR EXISTS (SELECT 1 FROM public.koala_access_team_members m
       WHERE m."spaceId"=office AND m."teamId"=team AND m."userId"=person))
   ELSE false END
$$;
REVOKE ALL ON FUNCTION koala_chat_share_covers(text,text,text,text,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION koala_chats_access_rows(target_user TEXT DEFAULT NULL)
RETURNS TABLE(thread_id TEXT,full_history BOOLEAN,writable BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500
SET search_path=pg_catalog,public,pg_temp SET jit=off SET plan_cache_mode=force_custom_plan AS $$
  WITH person AS MATERIALIZED (
    SELECT COALESCE(target_user,NULLIF(current_setting('app.user_id',true),'')) AS id
    WHERE (SELECT public.app_rls_bypass()) OR target_user IS NULL OR target_user=NULLIF(current_setting('app.user_id',true),'')
  ), membership AS MATERIALIZED (
    SELECT m."spaceId",p.id,public.koala_company_role(m."spaceId",p.id) AS role,
      public.koala_chat_internal_recipient(m."spaceId",p.id) AS internal,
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
    WHERE public.koala_chat_share_covers(m."spaceId",s.recipient,s."userId",s."teamId",m.id)
  ), exits AS MATERIALIZED (
    SELECT e."threadId" FROM public.koala_chats_exits e JOIN person p ON p.id=e."userId"
  ), candidates AS MATERIALIZED (
    SELECT t.id,c."ownerUserId"=m.id AND c.kind='personal' AS owned,
      -- Koala fork, chat condivisa (21/11/2026): an agent added to a chat is also in it, so a
      -- person sees the chat only while they can use every agent in it, as with a group.
      COALESCE(a.access->>'level'<>'hidden',false) AND NOT EXISTS (
        SELECT 1 FROM public.koala_chats_agents ka LEFT JOIN access ga ON ga.bot_id=ka."botId"
        WHERE ka."threadId"=t.id AND COALESCE(ga.access->>'level','hidden')='hidden')
      -- Koala fork, team (21/11/2026): a team in a chat brings all its current agents.
      AND NOT EXISTS (
        SELECT 1 FROM public.koala_chats_teams kt
        JOIN public.koala_agent_team_members tm ON tm."teamId"=kt."teamId"
        LEFT JOIN access ta ON ta.bot_id=tm."botId"
        WHERE kt."threadId"=t.id AND COALESCE(ta.access->>'level','hidden')='hidden') AS visible,
      m.internal,c.kind,c."threadId" IS NULL AS unmanaged,m.since,c."latestMessageAt",
      t.id IN (SELECT "threadId" FROM exits) AS exited,
      t.id IN (SELECT "threadId" FROM shared) AS shared,
      a.access->>'level'='full' OR COALESCE((a.access->'boundaries'->>'activity')::boolean,false) AS activity,
      CASE WHEN t."botId" IS NULL THEN public.koala_can_see_thread(t.id,m.id) ELSE false END AS other_visible
    FROM public.threads t JOIN membership m ON m."spaceId"=t."spaceId" AND m.role IS NOT NULL
    LEFT JOIN public.koala_chats c ON c."threadId"=t.id LEFT JOIN access a ON a.bot_id=t."botId"
    -- Koala fork, chat nella barra (21/11/2026): a deleted chat is out of every reading.
    WHERE (t."isPrimary" OR c."threadId" IS NOT NULL) AND c."deletedAt" IS NULL
  ), rights AS (
    SELECT id,COALESCE(owned,false) OR (visible AND kind='primary' AND activity AND (internal OR shared))
      OR (NOT exited AND ((visible AND (kind='personal' AND shared OR unmanaged AND internal)) OR (other_visible AND (internal OR shared)))) AS history_allowed,
      NOT exited AND visible AND since IS NOT NULL AND kind='personal' AS private,
      visible OR other_visible AS agent_visible,since,"latestMessageAt" FROM candidates
  ) SELECT id,history_allowed,history_allowed AND agent_visible FROM rights
    WHERE history_allowed OR (private AND "latestMessageAt">=since)
$$;

CREATE OR REPLACE FUNCTION koala_use_chat_readers(target_threads TEXT[])
RETURNS TABLE(thread_id TEXT,user_id TEXT) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
BEGIN
  IF NOT public.app_rls_bypass() THEN
    RAISE EXCEPTION 'Signed system context required' USING ERRCODE='42501';
  END IF;
  RETURN QUERY WITH chats AS MATERIALIZED (
    SELECT c.* FROM public.koala_chats c WHERE c."threadId"=ANY(target_threads) AND c.kind='personal'
  ), members AS MATERIALIZED (
    SELECT m."spaceId",m."userId" FROM public.space_members m
    WHERE m."spaceId" IN (SELECT "spaceId" FROM chats)
  ), access AS MATERIALIZED (
    SELECT m."userId",a.bot_id,a.access FROM members m CROSS JOIN LATERAL public.koala_effective_bot_access_rows(
      m."userId",ARRAY(SELECT DISTINCT "botId" FROM chats WHERE "spaceId"=m."spaceId"),false) a
  )
  SELECT c."threadId",m."userId" FROM chats c JOIN members m ON m."spaceId"=c."spaceId"
  LEFT JOIN access a ON a."userId"=m."userId" AND a.bot_id=c."botId"
  WHERE c."ownerUserId"=m."userId" OR (a.access->>'level'<>'hidden'
    AND NOT EXISTS (SELECT 1 FROM public.koala_chats_exits e WHERE e."threadId"=c."threadId" AND e."userId"=m."userId")
    AND EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId"=c."threadId" AND public.koala_chat_share_covers(m."spaceId",s.recipient,s."userId",s."teamId",m."userId")));
END $$;

CREATE OR REPLACE FUNCTION koala_levels_audience(target_space text, target_thread text)
RETURNS TABLE(person text, internal boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
BEGIN
  IF NOT public.app_rls_bypass() THEN
    RAISE EXCEPTION 'Signed system context required' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
    WITH destination AS MATERIALIZED (
      SELECT t.id, c.kind = 'personal' AS personal,t."isPrimary" AS primary_chat
      FROM public.threads t LEFT JOIN public.koala_chats c ON c."threadId"=t.id
      WHERE t.id=target_thread AND t."spaceId"=target_space
    ), readers AS MATERIALIZED (
      SELECT r.user_id FROM destination d
      CROSS JOIN LATERAL public.koala_use_chat_readers(ARRAY[d.id]) r WHERE d.personal
    )
    SELECT sm."userId", 'guest' <> ALL(regexp_split_to_array(m.role, '\s*,\s*')) AND 'guest' <> ALL(regexp_split_to_array(sm.role, '\s*,\s*'))
    FROM destination d JOIN public.space_members sm ON sm."spaceId"=target_space
    JOIN public.member m ON m."organizationId"=sm."organizationId" AND m."userId"=sm."userId"
    WHERE CASE WHEN d.personal THEN sm."userId" IN (SELECT user_id FROM readers)
      WHEN d.primary_chat THEN d.id IN (SELECT public.koala_use_full_threads(sm."userId"))
      ELSE public.koala_can_see_thread(d.id,sm."userId") END;
END $$;

CREATE OR REPLACE FUNCTION koala_level_run_granted(s text,k text,item text,r_id text,active_bot text,actor text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
 WITH RECURSIVE chain AS (
   SELECT r.id,r."botId",r."userId",r."threadId",r."delegatedFromRunId",ARRAY[r.id] AS path
   FROM public.runs r WHERE r.id=r_id AND r."spaceId"=s AND r."userId"=actor AND r."botId"=active_bot
   UNION ALL SELECT p.id,p."botId",p."userId",p."threadId",p."delegatedFromRunId",c.path||p.id
   FROM chain c JOIN public.runs p ON p.id=c."delegatedFromRunId" AND p."spaceId"=s
   WHERE cardinality(c.path)<16 AND NOT p.id=ANY(c.path)
 ), recipients AS (
   SELECT c.id,sm."userId" FROM chain c JOIN public.space_members sm ON sm."spaceId"=s
   LEFT JOIN public.koala_chats kc ON kc."threadId"=c."threadId"
   WHERE kc."threadId" IS NULL OR (kc.kind='primary' AND public.koala_chat_internal_recipient(s,sm."userId"))
     OR (kc.kind='personal' AND kc."ownerUserId"=sm."userId") OR (NOT EXISTS (
     SELECT 1 FROM public.koala_chats_exits e WHERE e."threadId"=c."threadId" AND e."userId"=sm."userId")
     AND EXISTS (SELECT 1 FROM public.koala_chats_shares sh WHERE sh."threadId"=c."threadId" AND public.koala_chat_share_covers(s,sh.recipient,sh."userId",sh."teamId",sm."userId")))
 )
 SELECT EXISTS (SELECT 1 FROM chain WHERE "delegatedFromRunId" IS NULL) AND NOT EXISTS (
   SELECT 1 FROM chain c WHERE NOT public.koala_level_granted(s,k,item,c."userId") OR
     NOT EXISTS (SELECT 1 FROM public.koala_level_grants g WHERE g."spaceId"=s AND g.kind=k AND g.resource=item
       AND g.recipient='agent' AND g.who=c."botId") OR
     NOT EXISTS (SELECT 1 FROM recipients a WHERE a.id=c.id AND a."userId"=c."userId")
 ) AND NOT EXISTS (SELECT 1 FROM recipients a WHERE NOT public.koala_level_granted(s,k,item,a."userId"))
$$;

CREATE OR REPLACE FUNCTION koala_officina_table(thread_id TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.koala_johnny_follows f
    JOIN public.threads t ON t.id = f."threadId"
    LEFT JOIN public.koala_chats c ON c."threadId" = t.id AND c."spaceId" = t."spaceId"
    LEFT JOIN public.chat_groups g ON g.id = t."groupId"
    WHERE f."threadId" = thread_id
      AND (g.id IS NOT NULL OR c."teamId" IS NOT NULL
        OR EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId" = t.id))
      AND EXISTS (SELECT 1 FROM public.koala_support_people p
        WHERE p."spaceId" = t."spaceId" AND (
          c."ownerUserId" = p."userId"
          OR EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId" = t.id AND public.koala_chat_share_covers(t."spaceId",s.recipient,s."userId",s."teamId",p."userId"))
          OR (g.id IS NOT NULL AND public.koala_can_read_thread(t.id, p."userId")))))
$$;

COMMIT;
