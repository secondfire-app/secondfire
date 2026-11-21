-- Koala fork, team (21/11/2026), proposal approved by the owner (case b00c4373): a team is an
-- entity of the space made of agents, with a leader. It can have many chats, each a person's chat
-- with the leader linked to the team, and a whole team can join any chat. A chat follows its
-- team: who is in the team is who is in the chat. Forward-only: dropping these tables would lose
-- which chats belong to which team.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_agent_teams (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  -- Deleting the leader agent deletes its chats (koala_chats.botId), so the team goes with them.
  "leaderBotId" TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdByUserId" TEXT NOT NULL,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE ("spaceId",id)
);
CREATE UNIQUE INDEX IF NOT EXISTS koala_agent_teams_name_idx ON koala_agent_teams("spaceId",lower(btrim(name)));
CREATE TABLE IF NOT EXISTS koala_agent_team_members (
  "teamId" TEXT NOT NULL,
  "spaceId" TEXT NOT NULL,
  "botId" TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("teamId","botId"),
  FOREIGN KEY ("spaceId","teamId") REFERENCES koala_agent_teams("spaceId",id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_agent_team_members_bot_idx ON koala_agent_team_members("botId");

-- The team a chat belongs to (its chats in the sidebar, its leader answering). A deleted team
-- leaves its chats to the leader agent.
ALTER TABLE koala_chats ADD COLUMN IF NOT EXISTS "teamId" TEXT;
ALTER TABLE koala_chats DROP CONSTRAINT IF EXISTS koala_chats_team_fkey;
ALTER TABLE koala_chats ADD CONSTRAINT koala_chats_team_fkey FOREIGN KEY ("spaceId","teamId")
  REFERENCES koala_agent_teams("spaceId",id) ON DELETE SET NULL ("teamId") ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS koala_chats_team_idx ON koala_chats("teamId") WHERE "teamId" IS NOT NULL;

-- Teams in a chat: its own team, and any team the chat's owner added.
CREATE TABLE IF NOT EXISTS koala_chats_teams (
  "threadId" TEXT NOT NULL,
  "spaceId" TEXT NOT NULL,
  "teamId" TEXT NOT NULL,
  "addedByUserId" TEXT NOT NULL,
  "addedByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("threadId","teamId"),
  FOREIGN KEY ("spaceId","threadId") REFERENCES koala_chats("spaceId","threadId") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId","teamId") REFERENCES koala_agent_teams("spaceId",id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_chats_teams_team_idx ON koala_chats_teams("teamId");

ALTER TABLE koala_chats_changes DROP CONSTRAINT IF EXISTS koala_chats_changes_kind_check;
ALTER TABLE koala_chats_changes ADD CONSTRAINT koala_chats_changes_kind_check
  CHECK (kind IN ('created','renamed','shared','left','agent_added','agent_removed','team_added','team_removed'));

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
    WHERE t."isPrimary" OR c."threadId" IS NOT NULL
  ), rights AS (
    SELECT id,COALESCE(owned,false) OR (visible AND kind='primary' AND activity)
      OR (NOT exited AND ((visible AND (kind='personal' AND shared OR unmanaged)) OR other_visible)) AS history_allowed,
      NOT exited AND visible AND since IS NOT NULL AND kind='personal' AS private,
      visible OR other_visible AS agent_visible,since,"latestMessageAt" FROM candidates
  ) SELECT id,history_allowed,history_allowed AND agent_visible FROM rights
    WHERE history_allowed OR (private AND "latestMessageAt">=since)
$$;

-- Written only by the checked services as the system. Teams are read in their space; a chat's
-- teams like the chat's sharing.
ALTER TABLE koala_agent_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_agent_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_chats_teams ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_teams_system ON koala_agent_teams;
CREATE POLICY koala_teams_system ON koala_agent_teams USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_teams_tenant ON koala_agent_teams;
CREATE POLICY koala_teams_tenant ON koala_agent_teams FOR SELECT
  USING ("spaceId"=NULLIF(current_setting('app.space_id',true),''));
DROP POLICY IF EXISTS koala_teams_system ON koala_agent_team_members;
CREATE POLICY koala_teams_system ON koala_agent_team_members USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_teams_tenant ON koala_agent_team_members;
CREATE POLICY koala_teams_tenant ON koala_agent_team_members FOR SELECT
  USING ("spaceId"=NULLIF(current_setting('app.space_id',true),''));
DROP POLICY IF EXISTS koala_chats_system ON koala_chats_teams;
CREATE POLICY koala_chats_system ON koala_chats_teams USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_tenant ON koala_chats_teams;
CREATE POLICY koala_chats_tenant ON koala_chats_teams FOR SELECT
  USING ("threadId" IN (SELECT koala_chats_full_history_threads()));
SELECT public.koala_refresh_barriers(ARRAY['koala_agent_teams','koala_agent_team_members','koala_chats_teams']);
COMMIT;
