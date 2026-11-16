-- Koala fork: new uploads/imports have no chat association until their row exists.
-- Keep the read set non-correlated and retain the original tenant/agent/run policies.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_linked_artifacts() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c."artifactId" FROM public.koala_chats_artifacts c
  JOIN public.threads t ON t.id=c."threadId"
  WHERE t."spaceId"=NULLIF(current_setting('app.space_id',true),'')
$$;
REVOKE ALL ON FUNCTION koala_chats_linked_artifacts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_linked_artifacts() TO rakazo_app;
ALTER POLICY koala_chats_visibility ON artifacts USING (
  (SELECT app_rls_bypass()) OR id NOT IN (SELECT koala_chats_linked_artifacts())
  OR id IN (SELECT koala_chats_readable_artifacts())
);
COMMIT;
