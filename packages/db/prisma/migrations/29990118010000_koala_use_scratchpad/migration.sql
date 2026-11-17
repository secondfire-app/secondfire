-- Koala fork: scratchpad contents follow their source chat's full readers.
BEGIN;
DROP POLICY IF EXISTS koala_use_visibility ON scratchpad_items;
CREATE POLICY koala_use_visibility ON scratchpad_items AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR id NOT IN (SELECT koala_use_hidden_items('scratchpad',NULLIF(current_setting('app.space_id',true),''))));
CREATE OR REPLACE FUNCTION koala_use_delete_scratchpad_origin() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  DELETE FROM public.koala_use_origins WHERE kind='scratchpad' AND "itemId"=OLD.id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_use_delete_scratchpad_origin ON scratchpad_items;
CREATE TRIGGER koala_use_delete_scratchpad_origin AFTER DELETE ON scratchpad_items
  FOR EACH ROW EXECUTE FUNCTION koala_use_delete_scratchpad_origin();
CREATE OR REPLACE FUNCTION koala_use_delete_thread_scratchpad() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  DELETE FROM public.scratchpad_items WHERE id IN (SELECT "itemId" FROM public.koala_use_origins
    WHERE kind='scratchpad' AND "sourceThreadId"=OLD.id AND "chatScoped");
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS koala_use_delete_thread_scratchpad ON threads;
CREATE TRIGGER koala_use_delete_thread_scratchpad BEFORE DELETE ON threads
  FOR EACH ROW EXECUTE FUNCTION koala_use_delete_thread_scratchpad();
REVOKE ALL ON FUNCTION koala_use_delete_scratchpad_origin(),koala_use_delete_thread_scratchpad() FROM PUBLIC;
COMMIT;
