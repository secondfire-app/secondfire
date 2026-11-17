-- Koala fork: file provenance uses the fork's registry, including offline deletion tombstones.
BEGIN;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "fileComputerId" TEXT;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "filePath" TEXT;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "sourceArtifactId" TEXT;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "removedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS koala_use_files_computer_idx ON koala_use_origins ("fileComputerId","filePath") WHERE kind='file';
CREATE OR REPLACE FUNCTION koala_use_remove_thread_files() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  UPDATE public.koala_use_origins SET "removedAt"=clock_timestamp()
    WHERE kind='file' AND "sourceThreadId"=OLD.id AND "chatScoped";
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS koala_use_remove_thread_files ON threads;
CREATE TRIGGER koala_use_remove_thread_files BEFORE DELETE ON threads
  FOR EACH ROW EXECUTE FUNCTION koala_use_remove_thread_files();
CREATE OR REPLACE FUNCTION koala_use_clear_thread_files(target_thread TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT (public.app_rls_bypass() OR public.koala_can_write_thread(target_thread)) THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE='42501';
  END IF;
  UPDATE public.koala_use_origins SET "removedAt"=clock_timestamp()
    WHERE kind='file' AND "sourceThreadId"=target_thread AND "chatScoped";
END $$;
REVOKE ALL ON FUNCTION koala_use_remove_thread_files(),koala_use_clear_thread_files(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_use_clear_thread_files(TEXT) TO rakazo_app;
COMMIT;
