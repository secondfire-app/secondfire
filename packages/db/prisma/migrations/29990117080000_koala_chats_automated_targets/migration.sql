-- Koala fork: unattended routines use the principal; human chat identities remain unchanged.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_routine_target() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.threads WHERE id=NEW."threadId" AND NOT "isPrimary") THEN
    SELECT id INTO NEW."threadId" FROM public.threads WHERE "primaryBotId"=NEW."botId";
    IF NEW."threadId" IS NULL THEN RAISE EXCEPTION 'Agent principal conversation not found'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_chats_routine_target ON routines;
CREATE TRIGGER koala_chats_routine_target BEFORE INSERT OR UPDATE OF "threadId","botId" ON routines
  FOR EACH ROW EXECUTE FUNCTION koala_chats_routine_target();

CREATE OR REPLACE FUNCTION koala_chats_run_target() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.trigger IN ('routine','webhook','messaging','bot_message','created','tickets','spawn')
    AND EXISTS(SELECT 1 FROM public.threads WHERE id=NEW."threadId" AND NOT "isPrimary") THEN
    RAISE EXCEPTION 'Automated work requires the agent principal conversation' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_chats_run_target ON runs;
CREATE TRIGGER koala_chats_run_target BEFORE INSERT OR UPDATE OF "threadId",trigger ON runs
  FOR EACH ROW EXECUTE FUNCTION koala_chats_run_target();
COMMIT;
