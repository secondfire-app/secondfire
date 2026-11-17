-- Koala fork: preserve the existing conversation and its company audience exactly once.
BEGIN;
UPDATE threads SET "primaryBotId"="botId" WHERE "isPrimary" AND "botId" IS NOT NULL AND "primaryBotId" IS DISTINCT FROM "botId";
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM koala_chats_installation) THEN
    INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,"isLegacy")
    SELECT t.id,t."spaceId",b.id,COALESCE(creator.id,company_owner."userId"),COALESCE(creator.name,company_owner.name,''),'primary',true
    FROM threads t JOIN bots b ON b.id=t."botId"
    LEFT JOIN space_members sm ON sm."spaceId"=t."spaceId" AND sm."userId"=b."userId"
    LEFT JOIN "user" creator ON creator.id=sm."userId"
    LEFT JOIN LATERAL (
      SELECT m."userId",u.name FROM space_members m JOIN "user" u ON u.id=m."userId"
      WHERE m."spaceId"=t."spaceId" AND 'owner'=ANY(regexp_split_to_array(m.role,'\s*,\s*'))
      ORDER BY m."createdAt",m."userId" LIMIT 1
    ) company_owner ON true
    WHERE t."isPrimary" AND COALESCE(creator.id,company_owner."userId") IS NOT NULL
    ON CONFLICT ("threadId") DO NOTHING;
    INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient)
    SELECT 'koala-chats-legacy:'||"threadId","spaceId","threadId",'everyone' FROM koala_chats WHERE kind='primary'
    ON CONFLICT DO NOTHING;
    INSERT INTO koala_chats_installation (id) VALUES (true);
  END IF;
END $$;
DROP INDEX IF EXISTS "threads_botId_key";

CREATE OR REPLACE FUNCTION koala_chats_create_primary() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW."isPrimary" AND NEW."botId" IS NOT NULL THEN
    INSERT INTO public.koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind)
    SELECT NEW.id,NEW."spaceId",b.id,b."userId",COALESCE(u.name,''),'primary'
    FROM public.bots b LEFT JOIN public."user" u ON u.id=b."userId" WHERE b.id=NEW."botId"
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_chats_create_primary ON threads;
CREATE TRIGGER koala_chats_create_primary AFTER INSERT ON threads FOR EACH ROW EXECUTE FUNCTION koala_chats_create_primary();
REVOKE ALL ON FUNCTION koala_chats_create_primary() FROM PUBLIC;
COMMIT;
