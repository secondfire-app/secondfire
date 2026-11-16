-- Koala fork: the principal is agent activity and always has the company audience.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_create_primary() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET timezone='UTC' AS $$
BEGIN
  IF NEW."isPrimary" AND NEW."botId" IS NOT NULL THEN
    INSERT INTO public.koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind)
    SELECT NEW.id,NEW."spaceId",b.id,b."userId",COALESCE(u.name,''),'primary'
    FROM public.bots b LEFT JOIN public."user" u ON u.id=b."userId" WHERE b.id=NEW."botId"
    ON CONFLICT DO NOTHING;
    INSERT INTO public.koala_chats_shares (id,"spaceId","threadId",recipient)
    VALUES ('koala-chats-primary:'||NEW.id,NEW."spaceId",NEW.id,'everyone') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
-- Also repair development data whose former main conversation had lost its audience.
INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient)
SELECT 'koala-chats-primary:'||t.id,t."spaceId",t.id,'everyone'
FROM threads t JOIN koala_chats c ON c."threadId"=t.id WHERE t."isPrimary" AND t."botId" IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION koala_chats_primary_audience() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE target_thread TEXT;
BEGIN
  -- An UPDATE can move the company share elsewhere; validate the conversation it leaves.
  target_thread:=OLD."threadId";
  IF EXISTS (SELECT 1 FROM public.threads t JOIN public.spaces s ON s.id=t."spaceId"
    WHERE t.id=target_thread AND t."isPrimary" AND t."botId" IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM public.koala_chats_shares s WHERE s."threadId"=target_thread AND s.recipient='everyone') THEN
    RAISE EXCEPTION 'Agent activity must remain shared with the company' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_chats_primary_audience ON koala_chats_shares;
CREATE CONSTRAINT TRIGGER koala_chats_primary_audience AFTER UPDATE OR DELETE ON koala_chats_shares
  DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION koala_chats_primary_audience();

CREATE OR REPLACE FUNCTION koala_chats_keep_primary() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW."isPrimary" AND NOT OLD."isPrimary" THEN
    RAISE EXCEPTION 'A personal chat cannot become agent activity' USING ERRCODE='23514';
  END IF;
  IF OLD."isPrimary" AND OLD."botId" IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.bots WHERE id=OLD."botId")
    AND EXISTS (SELECT 1 FROM public.spaces WHERE id=OLD."spaceId")
    AND (TG_OP='DELETE' OR NOT NEW."isPrimary" OR NEW."botId" IS DISTINCT FROM OLD."botId") THEN
    RAISE EXCEPTION 'Agent activity cannot be removed or converted to a personal chat' USING ERRCODE='23514';
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
DROP TRIGGER IF EXISTS koala_chats_keep_primary ON threads;
CREATE TRIGGER koala_chats_keep_primary BEFORE UPDATE OF "isPrimary","botId" OR DELETE ON threads
  FOR EACH ROW EXECUTE FUNCTION koala_chats_keep_primary();
REVOKE ALL ON FUNCTION koala_chats_create_primary(),koala_chats_primary_audience(),koala_chats_keep_primary() FROM PUBLIC;
COMMIT;
