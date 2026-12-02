BEGIN;
-- Old single-model grants keep exactly their existing reach. The administrator explicitly enables additional IDs.
ALTER TABLE organization_model_connections ADD COLUMN "enabledModelIds" text[] NOT NULL DEFAULT ARRAY[]::text[];
CREATE OR REPLACE FUNCTION koala_company_role_model_allowed(connection_id TEXT, person TEXT, space TEXT, provider_id TEXT, model_id TEXT)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_model_connections c
      JOIN public.member m ON m."organizationId" = c."organizationId" AND m."userId" = person
    WHERE c.id = connection_id AND c.provider = provider_id AND (c."modelId" = model_id OR model_id = ANY(c."enabledModelIds"))
      AND 'guest' <> ALL(regexp_split_to_array(m.role,'\s*,\s*')) AND EXISTS (
        SELECT 1 FROM public.spaces live WHERE live."organizationId" = c."organizationId"
        AND live."isDefault" AND live."deletingAt" IS NULL)
      AND (space IS NULL OR EXISTS (SELECT 1 FROM public.space_members sm
        JOIN public.spaces s ON s.id = sm."spaceId" AND s."deletingAt" IS NULL
        WHERE sm."spaceId" = space AND sm."organizationId" = c."organizationId" AND sm."userId" = person))
      AND (public.app_rls_bypass() OR person = nullif(current_setting('app.user_id', true), '')))
$$;
-- Only the manager gets a boolean answer. No private chat, routine or agent name leaves this function.
CREATE FUNCTION koala_company_model_has_pins(office text,person text,cid text,keep text[],new_default text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH connection AS MATERIALIZED (
    SELECT c.* FROM public.organization_model_connections c JOIN public.spaces s ON s."organizationId"=c."organizationId"
    JOIN public.member m ON m."organizationId"=c."organizationId" AND m."userId"=person
    WHERE public.app_rls_bypass() AND c.id=cid AND s.id=office AND s."deletingAt" IS NULL
      AND regexp_split_to_array(m.role,'\s*,\s*') && ARRAY['owner','admin']
  ), removed AS MATERIALIZED (
    SELECT DISTINCT c."organizationId" AS org,c.provider,model FROM connection c,
      unnest(c."enabledModelIds" || ARRAY[c."modelId"]) model WHERE NOT model=ANY(keep)
  ), replaced_main AS (
    SELECT EXISTS (SELECT 1 FROM public.space_setting_overrides o WHERE o."spaceId"=office AND o."userId"=person AND o.setting='models') AS in_office
    FROM public.space_members me WHERE me."userId"=person AND me."spaceId"=office AND
      (new_default='always' OR (new_default='ifUnset' AND (me."organizationModelConnectionId" IS NULL OR me."organizationModelConnectionId"=cid)))
  ), fixed AS (
    SELECT r.model FROM removed r JOIN public.user_model_role_choices p ON p."modelId"=r.model AND p."organizationConnectionId"=cid
      WHERE NOT(p."userId"=person AND p.role='main' AND p.position=0 AND EXISTS (SELECT 1 FROM replaced_main WHERE NOT in_office))
    UNION ALL SELECT r.model FROM removed r JOIN public.space_model_role_choices p ON p."modelId"=r.model AND p."organizationConnectionId"=cid
      WHERE NOT(p."userId"=person AND p."spaceId"=office AND p.role='main' AND p.position=0 AND EXISTS (SELECT 1 FROM replaced_main WHERE in_office))
    UNION ALL SELECT r.model FROM removed r JOIN public.koala_chat_model_preferences p ON p."modelId"=r.model AND p."credentialId"='organization:'||cid
  ), named AS (
    SELECT r.org,r.provider,r.model,s.id AS office FROM removed r JOIN public.spaces s ON s."organizationId"=r.org AND s."deletingAt" IS NULL
      JOIN public.bots b ON b."spaceId"=s.id AND b."archivedAt" IS NULL AND b."modelProvider"=r.provider AND b."modelId"=r.model
    UNION SELECT r.org,r.provider,r.model,s.id FROM removed r JOIN public.spaces s ON s."organizationId"=r.org AND s."deletingAt" IS NULL
      JOIN public.routines rt ON rt."spaceId"=s.id AND rt."modelProvider"=r.provider AND rt."modelId"=r.model
      JOIN public.bots b ON b.id=rt."botId" AND b."archivedAt" IS NULL
  )
  SELECT EXISTS (SELECT 1 FROM fixed) OR EXISTS (SELECT 1 FROM named n WHERE 1<>(
    SELECT count(*) FROM public.organization_model_connections alt WHERE alt."organizationId"=n.org AND alt.id<>cid
      AND alt.provider=n.provider AND (alt."modelId"=n.model OR n.model=ANY(alt."enabledModelIds"))
      AND NOT EXISTS (
        (SELECT g.recipient,g.who FROM public.koala_level_grants g WHERE g."spaceId"=n.office AND g.kind='model' AND g.resource=cid)
        EXCEPT
        (SELECT g.recipient,g.who FROM public.koala_level_grants g WHERE g."spaceId"=n.office AND g.kind='model' AND g.resource=alt.id)
      )))
$$;
REVOKE ALL ON FUNCTION koala_company_model_has_pins(text,text,text,text[],text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_company_model_has_pins(text,text,text,text[],text) TO rakazo_app;
COMMIT;
