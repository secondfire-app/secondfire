-- Koala fork: attachment origin is recorded at birth; old artifacts remain common.
BEGIN;
CREATE OR REPLACE FUNCTION koala_use_attachment_origin() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE source_thread TEXT; artifact_id TEXT;
BEGIN
  IF TG_TABLE_NAME='artifacts' THEN
    artifact_id:=NEW.id;
    SELECT "threadId" INTO source_thread FROM public.runs WHERE id=NEW."runId";
  ELSE
    artifact_id:=NEW."artifactId"; source_thread:=NEW."threadId";
  END IF;
  IF source_thread IS NOT NULL THEN
    INSERT INTO public.koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped")
      SELECT 'artifact',a.id,a."spaceId",a."botId",source_thread,a."runId",public.koala_use_thread_private(source_thread)
      FROM public.artifacts a WHERE a.id=artifact_id
      ON CONFLICT (kind,"itemId") DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_use_attachment_origin ON artifacts;
CREATE TRIGGER koala_use_attachment_origin AFTER INSERT ON artifacts
  FOR EACH ROW EXECUTE FUNCTION koala_use_attachment_origin();
DROP TRIGGER IF EXISTS koala_use_attachment_chat_origin ON koala_chats_artifacts;
CREATE TRIGGER koala_use_attachment_chat_origin AFTER INSERT ON koala_chats_artifacts
  FOR EACH ROW EXECUTE FUNCTION koala_use_attachment_origin();
DROP POLICY IF EXISTS koala_use_visibility ON artifacts;
CREATE POLICY koala_use_visibility ON artifacts AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR id NOT IN (SELECT koala_use_hidden_items('artifact',NULLIF(current_setting('app.space_id',true),''))));
REVOKE ALL ON FUNCTION koala_use_attachment_origin() FROM PUBLIC;
COMMIT;
