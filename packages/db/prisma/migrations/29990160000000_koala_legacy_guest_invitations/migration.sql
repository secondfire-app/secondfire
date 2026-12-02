-- Koala, 2 dicembre. Only the opener can restore an uncertain historical invitation.
BEGIN;
CREATE TABLE koala_chat_guest_reviews (
  "spaceId" text NOT NULL,
  "threadId" text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  "userId" text NOT NULL,
  "openerId" text NOT NULL,
  basis text NOT NULL CHECK (basis IN ('named','company','uncertain')),
  "suspendedAt" timestamptz,
  "confirmedAt" timestamptz,
  PRIMARY KEY ("threadId","userId"),
  FOREIGN KEY ("spaceId","userId") REFERENCES space_members ("spaceId","userId") ON DELETE CASCADE
);
CREATE INDEX koala_guest_notices ON koala_chat_guest_reviews ("spaceId","openerId")
  WHERE "suspendedAt" IS NOT NULL AND "confirmedAt" IS NULL;
ALTER TABLE koala_chat_guest_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_guest_review_system ON koala_chat_guest_reviews USING (app_rls_bypass());
CREATE POLICY koala_access_visibility ON koala_chat_guest_reviews AS RESTRICTIVE USING (app_rls_bypass());
CREATE POLICY koala_chats_visibility ON koala_chat_guest_reviews AS RESTRICTIVE FOR SELECT USING (app_rls_bypass());
CREATE POLICY koala_chats_insert ON koala_chat_guest_reviews AS RESTRICTIVE FOR INSERT WITH CHECK (app_rls_bypass());
CREATE POLICY koala_chats_update ON koala_chat_guest_reviews AS RESTRICTIVE FOR UPDATE USING (app_rls_bypass()) WITH CHECK (app_rls_bypass());
CREATE POLICY koala_chats_delete ON koala_chat_guest_reviews AS RESTRICTIVE FOR DELETE USING (app_rls_bypass());
GRANT SELECT,INSERT,UPDATE,DELETE ON koala_chat_guest_reviews TO rakazo_app;
CREATE TRIGGER koala_refresh_permissions AFTER INSERT OR UPDATE OR DELETE ON koala_chat_guest_reviews
  FOR EACH ROW EXECUTE FUNCTION koala_permissions_changed();

-- Save the November visibility decision while the original group rule still applies.
CREATE TEMP TABLE koala_old_guest_readers (
  thread_id text, person text, PRIMARY KEY(thread_id,person)
) ON COMMIT DROP;


CREATE OR REPLACE FUNCTION pg_temp.koala_former_chat_rows(target_user TEXT DEFAULT NULL)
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
      c.kind,c."threadId" IS NULL AS unmanaged,m.since,c."latestMessageAt",
      t.id IN (SELECT "threadId" FROM exits) AS exited,
      t.id IN (SELECT "threadId" FROM shared) AS shared,
      a.access->>'level'='full' OR COALESCE((a.access->'boundaries'->>'activity')::boolean,false) AS activity,
      CASE WHEN t."botId" IS NULL THEN public.koala_can_see_thread(t.id,m.id) ELSE false END AS other_visible
    FROM public.threads t JOIN membership m ON m."spaceId"=t."spaceId" AND m.role IS NOT NULL
    LEFT JOIN public.koala_chats c ON c."threadId"=t.id LEFT JOIN access a ON a.bot_id=t."botId"
    -- Koala fork, chat nella barra (21/11/2026): a deleted chat is out of every reading.
    WHERE (t."isPrimary" OR c."threadId" IS NOT NULL) AND c."deletedAt" IS NULL
  ), rights AS (
    SELECT id,COALESCE(owned,false) OR (visible AND kind='primary' AND activity)
      OR (NOT exited AND ((visible AND (kind='personal' AND shared OR unmanaged)) OR other_visible)) AS history_allowed,
      NOT exited AND visible AND since IS NOT NULL AND kind='personal' AS private,
      visible OR other_visible AS agent_visible,since,"latestMessageAt" FROM candidates
  ) SELECT id,history_allowed,history_allowed AND agent_visible FROM rights
    WHERE history_allowed OR (private AND "latestMessageAt">=since)
$$;

DO $$
DECLARE guest record;
 previous_user text:=current_setting('app.user_id',true);
 previous_space text:=current_setting('app.space_id',true);
BEGIN
 FOR guest IN SELECT sm."spaceId",sm."userId" FROM space_members sm
    JOIN member m ON m."organizationId"=sm."organizationId" AND m."userId"=sm."userId"
    WHERE NOT koala_chat_internal_recipient(sm."spaceId",sm."userId")
 LOOP
   PERFORM set_config('app.user_id',guest."userId",true),set_config('app.space_id',guest."spaceId",true);
   INSERT INTO koala_old_guest_readers
     SELECT r.thread_id,guest."userId" FROM pg_temp.koala_former_chat_rows(guest."userId") r
     JOIN threads t ON t.id=r.thread_id AND t."spaceId"=guest."spaceId" WHERE r.full_history
       AND NOT EXISTS (SELECT 1 FROM chat_groups g WHERE g.id=t."groupId" AND g."archivedAt" IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM koala_chats_exits x WHERE x."threadId"=t.id AND x."userId"=guest."userId")
     UNION SELECT t.id,guest."userId" FROM threads t WHERE t."spaceId"=guest."spaceId"
       AND EXISTS (SELECT 1 FROM chat_groups g WHERE g.id=t."groupId" AND g."archivedAt" IS NULL)
       AND koala_can_see_group(t."groupId",guest."userId")
     ON CONFLICT DO NOTHING;
 END LOOP;
 PERFORM set_config('app.user_id',COALESCE(previous_user,''),true),set_config('app.space_id',COALESCE(previous_space,''),true);
END $$;
DROP FUNCTION pg_temp.koala_former_chat_rows(text);

-- A successful effect belongs to the same office and the returned thread. Names are evidence only
-- for an unchanged, unambiguous account that existed at the time. Never copy requests into the log.
CREATE TEMP TABLE koala_guest_proof ON COMMIT DROP AS
WITH shares AS MATERIALIZED (
 SELECT c."threadId" thread_id,sh."userId" person FROM koala_chats c
 JOIN koala_chats_shares sh ON sh."threadId"=c."threadId" AND sh.recipient='user'
), effects AS MATERIALIZED (
 SELECT e."spaceId" office,e."idempotencyKey" effect_key,e.result->>'threadId' thread_id,
   e.request,e."updatedAt" happened FROM external_effects e
 JOIN runs run ON run.id=e."runId" AND run."spaceId"=e."spaceId"
 JOIN threads returned ON returned.id=e.result->>'threadId' AND returned."spaceId"=e."spaceId"
 LEFT JOIN koala_chats managed ON managed."threadId"=returned.id
 LEFT JOIN chat_groups grp ON grp.id=returned."groupId"
 WHERE run."userId"=COALESCE(managed."ownerUserId",grp."userId") AND e.status='completed' AND e.kind='create_shared_chat' AND e.result->>'created' IN ('group','chat') AND e.result ? 'threadId'
), named_group AS MATERIALIZED (
 SELECT e.thread_id,sm."userId" person FROM effects e JOIN threads t ON t.id=e.thread_id AND t."spaceId"=e.office
 JOIN space_members sm ON sm."spaceId"=e.office JOIN "user" u ON u.id=sm."userId"
 WHERE COALESCE(e.request->>'everyone','false')='false' AND jsonb_typeof(e.request->'people')='array'
   AND (e.request->'people' ? u.id OR (u."updatedAt"<=e.happened AND e.request->'people' ? u.name
     AND NOT EXISTS (SELECT 1 FROM space_members peer JOIN "user" v ON v.id=peer."userId"
       WHERE peer."spaceId"=e.office AND v.id<>u.id AND lower(v.name)=lower(u.name))))
), transitions AS MATERIALIZED (
 SELECT ch."threadId" thread_id,ch.payload->'recipients' recipients,
   lag(ch.payload->'recipients') OVER(PARTITION BY ch."threadId" ORDER BY ch."createdAt",ch.id) previous
 FROM koala_chats_changes ch JOIN koala_chats c ON c."threadId"=ch."threadId" AND c."ownerUserId"=ch."actorUserId" WHERE ch.kind='shared'  AND jsonb_typeof(ch.payload->'recipients')='array'
), people AS (
 SELECT thread_id,person FROM koala_old_guest_readers UNION SELECT thread_id,person FROM shares
 UNION SELECT thread_id,person FROM named_group
), evidence AS (
 SELECT t.id thread_id,t."spaceId" office,p.person,COALESCE(c."ownerUserId",g."userId") opener,
   old.person IS NOT NULL AS was_visible,sh.person IS NOT NULL AS direct,
   c."creationNonce" nonce, c."threadId" IS NOT NULL AS managed,
   EXISTS (SELECT 1 FROM transitions h WHERE h.thread_id=t.id AND h.recipients @>
      jsonb_build_array(jsonb_build_object('kind','user','id',p.person))
      AND h.previous IS NOT NULL AND NOT h.previous @> jsonb_build_array(jsonb_build_object('kind','user','id',p.person))) later_named,
   EXISTS (SELECT 1 FROM transitions h WHERE h.thread_id=t.id AND h.recipients @>
      jsonb_build_array(jsonb_build_object('kind','user','id',p.person))) recorded_share,
   EXISTS (SELECT 1 FROM named_group n WHERE n.thread_id=t.id AND n.person=p.person) group_named,
   EXISTS (SELECT 1 FROM effects e WHERE e.thread_id=t.id AND e.office=t."spaceId"
     AND c."creationNonce"='koala-shared-chat:'||e.effect_key AND jsonb_typeof(e.request->'people')='array'
     AND COALESCE(e.request->>'everyone','false')='false') tool_named,
   EXISTS (SELECT 1 FROM effects e WHERE e.thread_id=t.id AND e.office=t."spaceId"
     AND (t."groupId" IS NOT NULL OR c."creationNonce" LIKE 'group:%' OR c."creationNonce"='koala-shared-chat:'||e.effect_key)
     AND e.request->'everyone'='true'::jsonb) tool_company
 FROM people p JOIN threads t ON t.id=p.thread_id
 LEFT JOIN shares sh ON sh.thread_id=t.id AND sh.person=p.person
 LEFT JOIN koala_old_guest_readers old ON old.thread_id=t.id AND old.person=p.person
 LEFT JOIN koala_chats c ON c."threadId"=t.id LEFT JOIN chat_groups g ON g.id=t."groupId"
 WHERE COALESCE(c."ownerUserId",g."userId") IS NOT NULL AND (c.kind IS DISTINCT FROM 'personal' OR c."ownerUserId"<>p.person)
)
SELECT *, CASE
  WHEN direct AND (later_named OR (tool_named AND group_named) OR (recorded_share AND COALESCE(nonce,'') NOT LIKE 'koala-shared-chat:%'
     AND COALESCE(nonce,'') NOT LIKE 'group:%')) THEN 'named'
  WHEN group_named AND (NOT managed OR nonce LIKE 'group:%' AND direct) THEN 'named'
  WHEN tool_company OR (managed AND NOT direct) THEN 'company'
  ELSE 'uncertain' END AS basis FROM evidence;

INSERT INTO koala_chat_guest_reviews ("spaceId","threadId","userId","openerId",basis,"suspendedAt")
 SELECT office,thread_id,person,opener,basis,CASE WHEN was_visible AND basis<>'named' THEN now() END
 FROM koala_guest_proof WHERE was_visible OR (direct AND basis<>'named') OR group_named;
INSERT INTO audit_events (id,"organizationId","spaceId","actorType",action,"targetType","targetId",outcome,"threadId",metadata)
 SELECT gen_random_uuid()::text,sp."organizationId",r."spaceId",'system','chat.guest_access_suspended',
   'chat',r."threadId",'success',r."threadId",
   jsonb_build_object('guestId',r."userId",'basis',CASE WHEN r.basis='company' THEN 'reconstructed' ELSE 'uncertain' END)
 FROM koala_chat_guest_reviews r JOIN spaces sp ON sp.id=r."spaceId" WHERE r."suspendedAt" IS NOT NULL;


-- Approved named invitations survive role changes. A previously projected company recipient does not.
CREATE FUNCTION koala_chat_saved_share_covers(sh public.koala_chats_shares, person text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.koala_chat_share_covers(sh."spaceId",sh.recipient,sh."userId",sh."teamId",person)
 AND (sh.recipient<>'user' OR public.koala_chat_internal_recipient(sh."spaceId",person) OR NOT EXISTS (
   SELECT 1 FROM public.koala_chat_guest_reviews r WHERE r."threadId"=sh."threadId" AND r."userId"=person
   AND r.basis<>'named' AND r."confirmedAt" IS NULL))
$$;
CREATE FUNCTION koala_group_recipient(gid text,office text,person text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.koala_chat_internal_recipient(office,person) OR EXISTS (
   SELECT 1 FROM public.threads t JOIN public.koala_chat_guest_reviews r ON r."threadId"=t.id
   WHERE t."groupId"=gid AND r."spaceId"=office AND r."userId"=person AND (r.basis='named' OR r."confirmedAt" IS NOT NULL))
$$;
REVOKE ALL ON FUNCTION koala_chat_saved_share_covers(public.koala_chats_shares,text),koala_group_recipient(text,text,text) FROM PUBLIC;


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
    WHERE public.koala_chat_saved_share_covers(s,m.id)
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
      m.internal,t."groupId" IS NOT NULL AS grouped,c.kind,c."threadId" IS NULL AS unmanaged,m.since,c."latestMessageAt",
      t.id IN (SELECT "threadId" FROM exits) AS exited,
      t.id IN (SELECT "threadId" FROM shared) AS shared,
      a.access->>'level'='full' OR COALESCE((a.access->'boundaries'->>'activity')::boolean,false) AS activity,
      CASE WHEN t."botId" IS NULL THEN public.koala_can_see_thread(t.id,m.id) ELSE false END AS other_visible
    FROM public.threads t JOIN membership m ON m."spaceId"=t."spaceId" AND m.role IS NOT NULL
    LEFT JOIN public.koala_chats c ON c."threadId"=t.id LEFT JOIN access a ON a.bot_id=t."botId"
    -- Koala fork, chat nella barra (21/11/2026): a deleted chat is out of every reading.
    WHERE (t."isPrimary" OR c."threadId" IS NOT NULL) AND c."deletedAt" IS NULL
  ), rights AS (
    SELECT id,COALESCE(owned,false) OR (visible AND kind='primary' AND activity AND (internal OR (shared AND NOT exited)))
      OR (NOT exited AND ((visible AND (kind='personal' AND shared OR unmanaged AND internal)) OR (other_visible AND (internal OR shared OR grouped)))) AS history_allowed,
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
    AND EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId"=c."threadId" AND public.koala_chat_saved_share_covers(s,m."userId")));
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
   LEFT JOIN public.threads ct ON ct.id=c."threadId"
   LEFT JOIN public.koala_chats kc ON kc."threadId"=c."threadId"
   WHERE (kc."threadId" IS NULL AND (ct."groupId" IS NULL OR public.koala_group_recipient(ct."groupId",s,sm."userId"))) OR (kc.kind='primary' AND public.koala_chat_internal_recipient(s,sm."userId"))
     OR (kc.kind='personal' AND kc."ownerUserId"=sm."userId") OR (NOT EXISTS (
     SELECT 1 FROM public.koala_chats_exits e WHERE e."threadId"=c."threadId" AND e."userId"=sm."userId")
     AND EXISTS (SELECT 1 FROM public.koala_chats_shares sh WHERE sh."threadId"=c."threadId" AND public.koala_chat_saved_share_covers(sh,sm."userId")))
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
          OR EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId" = t.id AND public.koala_chat_saved_share_covers(s,p."userId"))
          OR (g.id IS NOT NULL AND public.koala_can_read_thread(t.id, p."userId")))))
$$;

CREATE OR REPLACE FUNCTION koala_can_see_group(target_group TEXT, target_user TEXT DEFAULT NULL) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.chat_groups g
    WHERE g.id=target_group AND public.koala_company_role(g."spaceId",target_user) IS NOT NULL
    AND public.koala_group_recipient(g.id,g."spaceId",COALESCE(target_user,NULLIF(current_setting('app.user_id',true),'')))
    AND NOT EXISTS (SELECT 1 FROM public.chat_group_members m WHERE m."groupId"=g.id
      AND public.koala_effective_bot_access(m."botId",target_user)->>'level'='hidden'))
$$;

CREATE OR REPLACE FUNCTION koala_visible_groups() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT g.id FROM public.chat_groups g WHERE public.koala_company_role(g."spaceId") IS NOT NULL
    AND public.koala_group_recipient(g.id,g."spaceId",NULLIF(current_setting('app.user_id',true),''))
    AND NOT EXISTS (SELECT 1 FROM public.chat_group_members m WHERE m."groupId"=g.id
      AND m."botId" NOT IN (SELECT public.koala_visible_bots()))
$$;

CREATE FUNCTION koala_guest_role_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE office text;
BEGIN
  IF 'guest' = ANY(regexp_split_to_array(OLD.role,'\s*,\s*'))
    OR 'guest' <> ALL(regexp_split_to_array(NEW.role,'\s*,\s*')) THEN RETURN NULL; END IF;
  office:=to_jsonb(NEW)->>'spaceId';
  WITH suspended AS (
    UPDATE public.koala_chat_guest_reviews r SET "suspendedAt"=clock_timestamp()
    FROM public.spaces sp,public.koala_chats c
    WHERE r."spaceId"=sp.id AND r."userId"=NEW."userId" AND sp."organizationId"=NEW."organizationId"
      AND (office IS NULL OR r."spaceId"=office) AND r.basis<>'named' AND r."confirmedAt" IS NULL
      AND r."suspendedAt" IS NULL AND c."threadId"=r."threadId" AND c."deletedAt" IS NULL
      AND EXISTS (SELECT 1 FROM public.koala_chats_shares sh WHERE sh."threadId"=c."threadId" AND sh."userId"=r."userId")
      AND NOT EXISTS (SELECT 1 FROM public.koala_chats_exits x WHERE x."threadId"=c."threadId" AND x."userId"=r."userId")
    RETURNING r.*,sp."organizationId")
  INSERT INTO public.audit_events (id,"organizationId","spaceId","actorType",action,"targetType","targetId",outcome,"threadId",metadata)
    SELECT gen_random_uuid()::text,"organizationId","spaceId",'system','chat.guest_access_suspended','chat',"threadId",'success',"threadId",
      jsonb_build_object('guestId',"userId",'basis',CASE WHEN basis='company' THEN 'reconstructed' ELSE 'uncertain' END) FROM suspended;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION koala_guest_role_changed() FROM PUBLIC;
CREATE TRIGGER koala_check_guest_role AFTER UPDATE OF role ON member FOR EACH ROW EXECUTE FUNCTION koala_guest_role_changed();
CREATE TRIGGER koala_check_guest_role AFTER UPDATE OF role ON space_members FOR EACH ROW EXECUTE FUNCTION koala_guest_role_changed();
COMMIT;
