BEGIN;
-- INSERT RETURNING checks SELECT policies before the AFTER trigger registers the models.
-- The primary model uses exactly the same named grant as every other model on the connection.
ALTER POLICY koala_level_model ON organization_model_connections USING (
  koala_level_visible("organizationId",'model',koala_model_resource(id,"modelId"))
  OR EXISTS (SELECT 1 FROM koala_company_models m WHERE m."connectionId"=organization_model_connections.id)
);

-- A proposal is explicitly submitted to the office administrator. It conveys no source-chat access.
CREATE FUNCTION koala_installation_subject(office text,author text,agent text,work text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH subject AS (SELECT NULLIF(current_setting('app.koala_subject',true),'')::jsonb AS actor)
  SELECT public.app_rls_bypass() AND (actor IS NULL OR (
    actor->>'spaceId'=office AND public.koala_levels_internal_member(office,actor->>'userId') AND
    CASE WHEN actor->>'botId' IS NOT NULL OR actor->>'runId' IS NOT NULL
      THEN actor->>'userId'=author AND actor->>'botId'=agent AND actor->>'runId'=work
      ELSE actor->>'userId'=author OR EXISTS (
        SELECT 1 FROM public.spaces s JOIN public.member m ON m."organizationId"=s."organizationId"
        WHERE s.id=office AND m."userId"=actor->>'userId' AND
          regexp_split_to_array(m.role,'\s*,\s*') && ARRAY['owner','admin'])
    END)) FROM subject
$$;
REVOKE ALL ON FUNCTION koala_installation_subject(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_installation_subject(text,text,text,text) TO rakazo_app;
CREATE POLICY koala_access_visibility ON koala_installation_proposals AS RESTRICTIVE
  USING (koala_installation_subject("spaceId","userId","botId","runId"));
CREATE POLICY koala_chats_visibility ON koala_installation_proposals AS RESTRICTIVE FOR SELECT
  USING (koala_installation_subject("spaceId","userId","botId","runId"));
CREATE POLICY koala_chats_insert ON koala_installation_proposals AS RESTRICTIVE FOR INSERT
  WITH CHECK (koala_installation_subject("spaceId","userId","botId","runId"));
CREATE POLICY koala_chats_update ON koala_installation_proposals AS RESTRICTIVE FOR UPDATE
  USING (koala_installation_subject("spaceId","userId","botId","runId"))
  WITH CHECK (koala_installation_subject("spaceId","userId","botId","runId"));
CREATE POLICY koala_chats_delete ON koala_installation_proposals AS RESTRICTIVE FOR DELETE USING (false);
COMMIT;
