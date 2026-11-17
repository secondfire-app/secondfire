-- Koala fork: inaccessible tombstones survive provider outages and feed retryable physical cleanup.
BEGIN;
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "purgedAt" TIMESTAMP(3);
ALTER TABLE koala_use_origins ADD COLUMN IF NOT EXISTS "artifactStorageKey" TEXT;
CREATE INDEX IF NOT EXISTS koala_use_cleanup_idx ON koala_use_origins ("purgedAt","removedAt") WHERE "removedAt" IS NOT NULL;
CREATE OR REPLACE FUNCTION koala_use_mark_thread_files_removed(target_thread TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  UPDATE public.koala_use_origins SET "removedAt"=clock_timestamp(),"purgedAt"=NULL
    WHERE kind='file' AND "sourceThreadId"=target_thread AND "chatScoped";
  UPDATE public.koala_use_origins o SET "removedAt"=clock_timestamp(),"purgedAt"=NULL,"artifactStorageKey"=a."storageKey"
    FROM public.artifacts a WHERE o.kind='artifact' AND o."itemId"=a.id AND o."sourceThreadId"=target_thread AND o."chatScoped";
  DELETE FROM public.artifacts a USING public.koala_use_origins o
    WHERE o.kind='artifact' AND o."itemId"=a.id AND o."sourceThreadId"=target_thread AND o."chatScoped";
END $$;
CREATE OR REPLACE FUNCTION koala_use_clear_thread_files(target_thread TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT (public.app_rls_bypass() OR public.koala_can_write_thread(target_thread)) THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE='42501';
  END IF;
  PERFORM public.koala_use_mark_thread_files_removed(target_thread);
END $$;
CREATE OR REPLACE FUNCTION koala_use_remove_thread_files() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM public.koala_use_mark_thread_files_removed(OLD.id);
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION koala_use_mark_thread_files_removed(TEXT),koala_use_remove_thread_files() FROM PUBLIC;
COMMIT;
