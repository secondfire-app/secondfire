-- Koala fork: provenance references inherit chat visibility; retained readers cannot mutate history.
BEGIN;
DO $$ DECLARE entry RECORD; col TEXT; predicate TEXT;
BEGIN
  FOR entry IN SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND EXISTS(
      SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped AND a.attname='sourceThreadId')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_source_visibility ON %I',entry.name);
    EXECUTE format('CREATE POLICY koala_chats_source_visibility ON %I AS RESTRICTIVE USING ((SELECT app_rls_bypass()) OR "sourceThreadId" IS NULL OR "sourceThreadId" IN (SELECT koala_chats_readable_threads()))',entry.name);
    IF entry.name='memory_revisions' THEN
      EXECUTE 'DROP POLICY IF EXISTS koala_chats_visibility ON memory_revisions';
      EXECUTE 'CREATE POLICY koala_chats_visibility ON memory_revisions AS RESTRICTIVE USING ((SELECT app_rls_bypass()) OR "sourceThreadId" IS NULL OR "sourceThreadId" IN (SELECT koala_chats_full_history_threads()) OR ("createdAt">=(SELECT koala_chats_privacy_since(NULLIF(current_setting(''app.space_id'',true),''''))) AND "sourceThreadId" IN (SELECT koala_chats_readable_threads())))';
    END IF;
  END LOOP;
  FOR entry IN SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname NOT LIKE 'koala_chats%'
      AND c.relname<>'thread_reads' AND (c.relname='threads' OR EXISTS(
        SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped AND a.attname='threadId'))
  LOOP
    col:=CASE WHEN entry.name='threads' THEN 'id' ELSE 'threadId' END;
    predicate:=format('(SELECT app_rls_bypass()) OR %1$I IS NULL OR %1$I IN (SELECT koala_chats_writable_threads())',col);
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_update ON %I',entry.name);
    EXECUTE format('CREATE POLICY koala_chats_update ON %I AS RESTRICTIVE FOR UPDATE USING (%s) WITH CHECK (%s)',entry.name,predicate,predicate);
    EXECUTE format('DROP POLICY IF EXISTS koala_chats_delete ON %I',entry.name);
    EXECUTE format('CREATE POLICY koala_chats_delete ON %I AS RESTRICTIVE FOR DELETE USING (%s)',entry.name,predicate);
    -- A principal is inserted before its metadata exists; agent creation owns its admission.
    IF entry.name<>'threads' THEN
      EXECUTE format('DROP POLICY IF EXISTS koala_chats_insert ON %I',entry.name);
      EXECUTE format('CREATE POLICY koala_chats_insert ON %I AS RESTRICTIVE FOR INSERT WITH CHECK (%s)',entry.name,predicate);
    END IF;
  END LOOP;
END $$;
COMMIT;
