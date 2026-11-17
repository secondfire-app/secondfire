-- Koala fork: durable memory follows the full readers of its source conversation.
-- Missing origins are pre-installation common data, never retroactively reassigned.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_use_origins (
  kind TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "botId" TEXT REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "sourceThreadId" TEXT REFERENCES threads(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "sourceRunId" TEXT REFERENCES runs(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "chatScoped" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (kind,"itemId")
);
CREATE INDEX IF NOT EXISTS koala_use_origins_chat_idx ON koala_use_origins("sourceThreadId",kind) WHERE "chatScoped";
CREATE INDEX IF NOT EXISTS koala_use_origins_space_idx ON koala_use_origins("spaceId",kind,"botId");
ALTER TABLE koala_use_origins ENABLE ROW LEVEL SECURITY;

-- A supplied user is accepted only from the signed system context or that user's tenant.
CREATE OR REPLACE FUNCTION koala_use_full_threads(target_user TEXT DEFAULT NULL) RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500
SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
  SELECT thread_id FROM public.koala_chats_access_rows(target_user) WHERE full_history
$$;
CREATE OR REPLACE FUNCTION koala_use_hidden_items(target_kind TEXT,target_space TEXT,target_user TEXT DEFAULT NULL,personal BOOLEAN DEFAULT true)
RETURNS SETOF TEXT LANGUAGE sql STABLE SECURITY DEFINER ROWS 500
SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
  SELECT o."itemId" FROM public.koala_use_origins o
  WHERE o.kind=target_kind AND o."spaceId"=target_space AND o."chatScoped"
    AND (NOT personal OR o."sourceThreadId" IS NULL OR o."sourceThreadId" NOT IN (
      SELECT public.koala_use_full_threads(target_user)))
    AND ((SELECT public.app_rls_bypass()) OR (target_space=NULLIF(current_setting('app.space_id',true),'')
      AND (target_user IS NULL OR target_user=NULLIF(current_setting('app.user_id',true),''))))
$$;
REVOKE ALL ON FUNCTION koala_use_full_threads(TEXT),koala_use_hidden_items(TEXT,TEXT,TEXT,BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_use_full_threads(TEXT),koala_use_hidden_items(TEXT,TEXT,TEXT,BOOLEAN) TO rakazo_app;

DROP POLICY IF EXISTS koala_use_system ON koala_use_origins;
CREATE POLICY koala_use_system ON koala_use_origins USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_use_tenant ON koala_use_origins;
CREATE POLICY koala_use_tenant ON koala_use_origins FOR SELECT USING (
  "spaceId"=NULLIF(current_setting('app.space_id',true),'')
  AND (NOT "chatScoped" OR "sourceThreadId" IN (SELECT koala_use_full_threads())));
DROP POLICY IF EXISTS koala_access_visibility ON koala_use_origins;
CREATE POLICY koala_access_visibility ON koala_use_origins AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR "botId" IS NULL OR koala_can_see_bot("botId"));
DROP POLICY IF EXISTS koala_chats_visibility ON koala_use_origins;
CREATE POLICY koala_chats_visibility ON koala_use_origins AS RESTRICTIVE FOR SELECT USING (
  (SELECT app_rls_bypass()) OR NOT "chatScoped" OR "sourceThreadId" IN (SELECT koala_use_full_threads()));
DROP POLICY IF EXISTS koala_chats_insert ON koala_use_origins;
CREATE POLICY koala_chats_insert ON koala_use_origins AS RESTRICTIVE FOR INSERT WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_update ON koala_use_origins;
CREATE POLICY koala_chats_update ON koala_use_origins AS RESTRICTIVE FOR UPDATE USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_chats_delete ON koala_use_origins;
CREATE POLICY koala_chats_delete ON koala_use_origins AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));

DROP POLICY IF EXISTS koala_use_visibility ON memory_documents;
CREATE POLICY koala_use_visibility ON memory_documents AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR id NOT IN (SELECT koala_use_hidden_items('memory',NULLIF(current_setting('app.space_id',true),''))));
DROP POLICY IF EXISTS koala_use_visibility ON memory_revisions;
CREATE POLICY koala_use_visibility ON memory_revisions AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR "documentId" NOT IN (SELECT koala_use_hidden_items('memory',NULLIF(current_setting('app.space_id',true),''))));

CREATE OR REPLACE FUNCTION koala_use_delete_memory_origin() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  DELETE FROM public.koala_use_origins WHERE kind='memory' AND "itemId"=OLD.id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_use_delete_memory_origin ON memory_documents;
CREATE TRIGGER koala_use_delete_memory_origin AFTER DELETE ON memory_documents
  FOR EACH ROW EXECUTE FUNCTION koala_use_delete_memory_origin();
CREATE OR REPLACE FUNCTION koala_use_delete_thread_memory() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  DELETE FROM public.memory_documents WHERE id IN (SELECT "itemId" FROM public.koala_use_origins
    WHERE kind='memory' AND "sourceThreadId"=OLD.id AND "chatScoped");
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS koala_use_delete_thread_memory ON threads;
CREATE TRIGGER koala_use_delete_thread_memory BEFORE DELETE ON threads
  FOR EACH ROW EXECUTE FUNCTION koala_use_delete_thread_memory();
REVOKE ALL ON FUNCTION koala_use_delete_memory_origin(),koala_use_delete_thread_memory() FROM PUBLIC;
COMMIT;
