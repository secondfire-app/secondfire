-- Koala fork: imported or directly written version chains can have more than one level.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_writable_artifact_families() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 COST 1
SET search_path=pg_catalog,public,pg_temp SET jit=off SET plan_cache_mode=force_custom_plan AS $$
  WITH RECURSIVE roots AS MATERIALIZED (
    SELECT id,COALESCE("rootArtifactId",id) AS root_id FROM public.artifacts
    WHERE "spaceId"=NULLIF(current_setting('app.space_id',true),'')
  ), family(root_id,id) AS (
    SELECT DISTINCT root_id,root_id FROM roots
    UNION
    SELECT f.root_id,a.id FROM family f JOIN public.artifacts a ON a."rootArtifactId"=f.id
  ), writable AS MATERIALIZED (SELECT public.koala_chats_writable_artifacts() AS id),
  blocked AS MATERIALIZED (
    SELECT DISTINCT root_id FROM family WHERE id NOT IN (SELECT id FROM writable)
  )
  SELECT id FROM roots WHERE root_id NOT IN (SELECT root_id FROM blocked)
$$;
REVOKE ALL ON FUNCTION koala_chats_writable_artifact_families() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_writable_artifact_families() TO rakazo_app;
CREATE OR REPLACE FUNCTION koala_chats_can_write_artifact_family(target_artifact TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT target_artifact IN (SELECT public.koala_chats_writable_artifact_families())
$$;
ALTER POLICY koala_chats_artifact_family_delete ON artifacts USING (
  (SELECT app_rls_bypass()) OR id IN (SELECT koala_chats_writable_artifact_families())
);
COMMIT;
