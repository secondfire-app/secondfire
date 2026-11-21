-- Koala fork, chat nella barra (21/11/2026), actions decided by the owner:
-- * each person pins a chat, archives (hides) it, or moves it into a section of their sidebar:
--   one row per person and chat, written only by the checked chat service as the system;
-- * the person who opened a chat, or a company administrator, deletes it: it leaves every list
--   and every reading at once, stays 30 days in «Eliminati di recente» and is then removed.
-- Forward-only: dropping the columns would bring deleted chats back to everyone.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_chats_places (
  "spaceId" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pinnedAt" TIMESTAMP(3),
  "archivedAt" TIMESTAMP(3),
  "sectionId" TEXT REFERENCES bot_sections(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("threadId","userId"),
  FOREIGN KEY ("spaceId","threadId") REFERENCES koala_chats("spaceId","threadId") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId","userId") REFERENCES space_members("spaceId","userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_chats_places_person_idx ON koala_chats_places("spaceId","userId");
CREATE INDEX IF NOT EXISTS koala_chats_places_section_idx ON koala_chats_places("sectionId");

ALTER TABLE koala_chats ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE koala_chats ADD COLUMN IF NOT EXISTS "deletedByUserId" TEXT;
ALTER TABLE koala_chats ADD COLUMN IF NOT EXISTS "deletedByName" TEXT;
CREATE INDEX IF NOT EXISTS koala_chats_deleted_idx ON koala_chats("deletedAt") WHERE "deletedAt" IS NOT NULL;

ALTER TABLE koala_chats_changes DROP CONSTRAINT IF EXISTS koala_chats_changes_kind_check;
ALTER TABLE koala_chats_changes ADD CONSTRAINT koala_chats_changes_kind_check
  CHECK (kind IN ('created','renamed','shared','left','agent_added','agent_removed','team_added','team_removed','deleted','restored'));

-- The barrier of 29990127000000 with one change: a deleted chat is readable by nobody.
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

-- The owner's own chats of 29990117210000, without the deleted ones.
CREATE OR REPLACE FUNCTION koala_chats_own_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 100 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c."threadId" FROM public.koala_chats c WHERE c."spaceId"=NULLIF(current_setting('app.space_id',true),'')
    AND c."ownerUserId"=NULLIF(current_setting('app.user_id',true),'') AND c.kind='personal'
    AND c."deletedAt" IS NULL
    AND public.koala_company_role(c."spaceId") IS NOT NULL
$$;

-- Written only by the checked chat service as the system; each person reads only their own rows.
ALTER TABLE koala_chats_places ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_chats_system ON koala_chats_places;
CREATE POLICY koala_chats_system ON koala_chats_places USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_tenant ON koala_chats_places;
CREATE POLICY koala_chats_tenant ON koala_chats_places FOR SELECT
  USING ("userId"=NULLIF(current_setting('app.user_id',true),'')
    AND "spaceId"=NULLIF(current_setting('app.space_id',true),''));
SELECT public.koala_refresh_barriers(ARRAY['koala_chats_places']);
COMMIT;
