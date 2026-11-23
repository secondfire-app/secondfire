-- Koala fork, «Officina» (23/11/2026), asked by the owner: the chats Johnny follows get a place
-- of their own in the sidebar and are called «tavoli». Inside the chat nothing fixed says that
-- Johnny reads: a person is told once, with a sheet, and confirms with «Ho capito».
-- Additive: one new table, one function. No existing row changes; nothing is deleted.
-- Reversible: dropping the table and the function turns it off (people would be asked again).
--
-- What is a table: a chat with «Johnny segue questa chat» on, shared, with Johnny among its
-- people. The function below is the same rule the API applies when a message is sent
-- (packages/db/src/koala-johnny-follow.ts); a test keeps the two together.
--
-- Who sees what:
-- - koala_officina_notices: the system only. The API reads and writes it after its own checks
--   (who may read the table confirms for themselves, once).
BEGIN;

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
          OR EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId" = t.id AND (
            s.recipient = 'everyone' OR s."userId" = p."userId"
            OR EXISTS (SELECT 1 FROM public.koala_access_team_members m
              WHERE m."teamId" = s."teamId" AND m."userId" = p."userId")))
          OR (g.id IS NOT NULL AND public.koala_can_read_thread(t.id, p."userId")))))
$$;
REVOKE ALL ON FUNCTION koala_officina_table(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_officina_table(TEXT) TO rakazo_app;

-- «Ho capito»: one row per person and per table, kept on the server so the sheet does not come
-- back on another phone. "source" says how the row came: the person confirmed, the person made
-- the table, or the person had already written there when the notice was a capsule in the chat.
CREATE TABLE IF NOT EXISTS koala_officina_notices (
  "threadId" TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  source TEXT NOT NULL DEFAULT 'person' CHECK (source IN ('person', 'creator', 'before')),
  "acknowledgedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("threadId", "userId")
);
CREATE INDEX IF NOT EXISTS koala_officina_notices_user_idx ON koala_officina_notices ("userId", "spaceId");
ALTER TABLE koala_officina_notices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_officina_notices_system ON koala_officina_notices;
CREATE POLICY koala_officina_notices_system ON koala_officina_notices USING ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT ON koala_officina_notices TO rakazo_app;
-- The table names a chat: the restrictive barriers of chats and agents apply to it too.
SELECT public.koala_refresh_barriers(ARRAY['koala_officina_notices']);

-- Whoever wrote in a followed chat since it has been followed saw the capsule «Johnny legge e
-- segue questa chat» above the field, and whoever turned the option on knew: both count as told.
INSERT INTO koala_officina_notices ("threadId", "userId", "spaceId", source)
SELECT DISTINCT f."threadId", m."authorUserId", f."spaceId", 'before'
FROM koala_johnny_follows f
JOIN messages m ON m."threadId" = f."threadId"
JOIN "user" u ON u.id = m."authorUserId"
WHERE m.role = 'user' AND m."createdAt" >= f."createdAt"
ON CONFLICT ("threadId", "userId") DO NOTHING;
INSERT INTO koala_officina_notices ("threadId", "userId", "spaceId", source)
SELECT f."threadId", f."enabledByUserId", f."spaceId", 'before'
FROM koala_johnny_follows f
WHERE f."enabledByUserId" IS NOT NULL
ON CONFLICT ("threadId", "userId") DO NOTHING;

COMMIT;
