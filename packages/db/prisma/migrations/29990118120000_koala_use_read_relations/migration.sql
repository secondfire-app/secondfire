-- Koala fork: inverse relations let Prisma emit SQL subqueries instead of hidden-ID lists.
-- All added columns live in the fork table; original resource tables gain no columns.
BEGIN;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "memoryId" TEXT;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "scratchpadId" TEXT;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "ticketId" TEXT;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "commentId" TEXT;
DO $$ DECLARE entry RECORD;
BEGIN
  FOR entry IN SELECT * FROM (VALUES
    ('memory','memoryId','memory_documents'),('scratchpad','scratchpadId','scratchpad_items'),
    ('ticket','ticketId','tickets'),('comment','commentId','ticket_comments')
  ) AS resources(kind,col,tbl) LOOP
    EXECUTE format('UPDATE koala_use_origins o SET %I=o."itemId" WHERE o.kind=%L AND EXISTS (SELECT 1 FROM %I r WHERE r.id=o."itemId")',entry.col,entry.kind,entry.tbl);
    EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS %I ON koala_use_origins (%I)','koala_use_origins_'||entry.col||'_key',entry.col);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='koala_use_origins'::regclass AND conname='koala_use_origins_'||entry.col||'_fkey') THEN
      EXECUTE format('ALTER TABLE koala_use_origins ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I(id) ON DELETE CASCADE ON UPDATE CASCADE','koala_use_origins_'||entry.col||'_fkey',entry.col,entry.tbl);
    END IF;
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION koala_use_link_resource() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  NEW."memoryId":=CASE WHEN NEW.kind='memory' THEN NEW."itemId" END;
  NEW."scratchpadId":=CASE WHEN NEW.kind='scratchpad' THEN NEW."itemId" END;
  NEW."ticketId":=CASE WHEN NEW.kind='ticket' THEN NEW."itemId" END;
  NEW."commentId":=CASE WHEN NEW.kind='comment' THEN NEW."itemId" END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_use_link_resource ON koala_use_origins;
CREATE TRIGGER koala_use_link_resource BEFORE INSERT OR UPDATE ON koala_use_origins
  FOR EACH ROW EXECUTE FUNCTION koala_use_link_resource();
REVOKE ALL ON FUNCTION koala_use_link_resource() FROM PUBLIC;

-- Only the two relevant personal chats are expanded. No all-chat resolver per member.
CREATE OR REPLACE FUNCTION koala_use_chat_readers(target_threads TEXT[])
RETURNS TABLE(thread_id TEXT,user_id TEXT) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
  WITH chats AS MATERIALIZED (
    SELECT c.* FROM public.koala_chats c WHERE c."threadId"=ANY(target_threads) AND c.kind='personal'
      AND ((SELECT public.app_rls_bypass()) OR c."spaceId"=NULLIF(current_setting('app.space_id',true),''))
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
    AND EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId"=c."threadId" AND (
      s.recipient='everyone' OR s."userId"=m."userId" OR EXISTS (
        SELECT 1 FROM public.koala_access_team_members tm WHERE tm."teamId"=s."teamId" AND tm."userId"=m."userId"))))
$$;
REVOKE ALL ON FUNCTION koala_use_chat_readers(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_use_chat_readers(TEXT[]) TO rakazo_app;
COMMIT;
