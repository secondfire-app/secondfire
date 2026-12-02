BEGIN;
-- The same credential can pay for different models. Its individual models have independent grants.
CREATE FUNCTION koala_model_resource(cid text, model text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog AS $$
 SELECT 'model:' || encode(sha256(convert_to(length(cid)::text || ':' || cid || model,'UTF8')),'hex')
$$;

CREATE TABLE koala_company_models (
  "connectionId" text NOT NULL REFERENCES organization_model_connections(id) ON DELETE CASCADE,
  "modelId" text NOT NULL,
  "organizationId" text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  PRIMARY KEY ("connectionId", "modelId")
);
INSERT INTO koala_company_models
SELECT DISTINCT c.id, m, c."organizationId" FROM organization_model_connections c,
  unnest(c."enabledModelIds" || ARRAY[c."modelId"]) m;

-- Copy every previous recipient only to its connection's original default, then retire the key-wide grant.
INSERT INTO koala_level_resources
SELECT r."spaceId",r.kind,koala_model_resource(c.id,c."modelId") FROM koala_level_resources r
JOIN organization_model_connections c ON c.id=r.resource WHERE r.kind='model' ON CONFLICT DO NOTHING;
INSERT INTO koala_level_grants
SELECT g."spaceId",g.kind,koala_model_resource(c.id,c."modelId"),g.recipient,g.who FROM koala_level_grants g
JOIN organization_model_connections c ON c.id=g.resource WHERE g.kind='model' ON CONFLICT DO NOTHING;
DELETE FROM koala_level_resources r WHERE r.kind='model' AND NOT EXISTS (
 SELECT 1 FROM koala_company_models m WHERE koala_model_resource(m."connectionId",m."modelId")=r.resource);

CREATE FUNCTION koala_sync_company_models() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW."organizationId" IS DISTINCT FROM OLD."organizationId" OR NEW.provider IS DISTINCT FROM OLD.provider) THEN
   RAISE EXCEPTION 'Per cambiare azienda o fornitore crea un nuovo collegamento.';
 END IF;
 DELETE FROM public.koala_company_models WHERE "connectionId"=NEW.id
   AND NOT ("modelId"=ANY(NEW."enabledModelIds" || ARRAY[NEW."modelId"]));
 INSERT INTO public.koala_company_models SELECT DISTINCT NEW.id,m,NEW."organizationId"
   FROM unnest(NEW."enabledModelIds" || ARRAY[NEW."modelId"]) m ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE FUNCTION koala_retire_model_grants() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 DELETE FROM public.koala_level_resources WHERE kind='model'
   AND resource=public.koala_model_resource(OLD."connectionId",OLD."modelId");
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION koala_sync_company_models(),koala_retire_model_grants() FROM PUBLIC;
CREATE TRIGGER koala_sync_company_models AFTER INSERT OR UPDATE OF "organizationId",provider,"modelId","enabledModelIds"
 ON organization_model_connections FOR EACH ROW EXECUTE FUNCTION koala_sync_company_models();
CREATE TRIGGER koala_retire_model_grants AFTER DELETE ON koala_company_models
 FOR EACH ROW EXECUTE FUNCTION koala_retire_model_grants();
ALTER TABLE koala_company_models ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON koala_company_models TO rakazo_app;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON koala_company_models FROM rakazo_app;
CREATE POLICY koala_named_model ON koala_company_models FOR SELECT USING (
 koala_level_visible("organizationId",'model',koala_model_resource("connectionId","modelId")));
DROP POLICY koala_level_model ON organization_model_connections;
CREATE POLICY koala_level_model ON organization_model_connections AS RESTRICTIVE FOR SELECT USING (
 EXISTS (SELECT 1 FROM koala_company_models m WHERE m."connectionId"=organization_model_connections.id));

ALTER FUNCTION koala_level_catalog(text) RENAME TO koala_level_catalog_before_model_grants;
REVOKE ALL ON FUNCTION koala_level_catalog_before_model_grants(text) FROM PUBLIC,rakazo_app;
CREATE FUNCTION koala_level_catalog(s text)
RETURNS TABLE(kind text,resource text,label text) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
 WITH items AS MATERIALIZED (SELECT * FROM public.koala_level_catalog_before_model_grants(s))
 SELECT * FROM items WHERE kind<>'model'
 UNION ALL SELECT i.kind,public.koala_model_resource(m."connectionId",m."modelId"),i.label || ' · ' || m."modelId"
 FROM items i JOIN public.koala_company_models m ON i.kind='model' AND m."connectionId"=i.resource
$$;
REVOKE ALL ON FUNCTION koala_level_catalog(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_level_catalog(text) TO rakazo_app;

ALTER FUNCTION koala_company_role_model_allowed(text,text,text,text,text) RENAME TO koala_company_role_model_registered;
REVOKE ALL ON FUNCTION koala_company_role_model_registered(text,text,text,text,text) FROM PUBLIC,rakazo_app;
CREATE FUNCTION koala_company_role_model_allowed(connection_id text,person text,space text,provider_id text,model_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.koala_company_role_model_registered(connection_id,person,space,provider_id,model_id)
 AND EXISTS (SELECT 1 FROM public.koala_company_models m JOIN public.space_members sm ON sm."organizationId"=m."organizationId"
  JOIN public.spaces s ON s.id=sm."spaceId" AND s."deletingAt" IS NULL
  JOIN public.member p ON p."organizationId"=m."organizationId" AND p."userId"=sm."userId"
  WHERE sm."userId"=person AND m."connectionId"=connection_id AND m."modelId"=model_id
  AND (space IS NULL OR space=s.id) AND public.koala_levels_internal_member(s.id,person)
  AND (regexp_split_to_array(p.role,'\s*,\s*') && ARRAY['owner','admin']
    OR public.koala_level_granted(s.id,'model',public.koala_model_resource(connection_id,model_id),person))
  AND (NULLIF(current_setting('app.koala_subject',true),'') IS NULL OR
     (NULLIF(current_setting('app.koala_subject',true),'')::jsonb @> jsonb_build_object('spaceId',s.id,'userId',person)
     AND public.koala_level_visible(m."organizationId",'model',public.koala_model_resource(connection_id,model_id)))))
$$;
REVOKE ALL ON FUNCTION koala_company_role_model_allowed(text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_company_role_model_allowed(text,text,text,text,text) TO rakazo_app;
CREATE OR REPLACE FUNCTION koala_company_model_has_pins(office text,person text,cid text,keep text[],new_default text)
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
        (SELECT g.recipient,g.who FROM public.koala_level_grants g WHERE g."spaceId"=n.office AND g.kind='model' AND g.resource=public.koala_model_resource(cid,n.model))
        EXCEPT
        (SELECT g.recipient,g.who FROM public.koala_level_grants g WHERE g."spaceId"=n.office AND g.kind='model' AND g.resource=public.koala_model_resource(alt.id,n.model))
      )))
$$;

-- The accountant keeps the exact model designated by the company across default changes.
ALTER TABLE organization_model_connections ADD COLUMN "practiceModelId" text;
UPDATE organization_model_connections SET "practiceModelId"="modelId" WHERE "forPractices";
CREATE FUNCTION koala_keep_practice_model() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT NEW."forPractices" THEN NEW."practiceModelId":=NULL;
 ELSIF NEW."practiceModelId" IS NULL THEN NEW."practiceModelId":=NEW."modelId";
 ELSIF NOT(NEW."practiceModelId"=ANY(NEW."enabledModelIds" || ARRAY[NEW."modelId"])) THEN
   NEW."practiceModelId":=NULL;
   NEW."forPractices":=false;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER koala_keep_practice_model BEFORE INSERT OR UPDATE ON organization_model_connections
 FOR EACH ROW EXECUTE FUNCTION koala_keep_practice_model();
ALTER TABLE organization_model_connections ADD CONSTRAINT koala_exact_practice_payer
 CHECK ("forPractices"=("practiceModelId" IS NOT NULL) AND
 ("practiceModelId" IS NULL OR "practiceModelId"=ANY("enabledModelIds" || ARRAY["modelId"])));

CREATE OR REPLACE FUNCTION koala_practice_model_options(office text,person text)
RETURNS TABLE(id text,label text,selected boolean) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.koala_model_resource(c.id,m."modelId"),c.label || ' · ' || m."modelId",
   c."practiceModelId" IS NOT DISTINCT FROM m."modelId"
 FROM public.organization_model_connections c JOIN public.koala_company_models m ON m."connectionId"=c.id
 WHERE c."organizationId"=public.koala_practice_model_duty(office,person)
 ORDER BY c.label,c.id,m."modelId"
$$;
CREATE OR REPLACE FUNCTION koala_choose_practice_model(office text,person text,choice text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE org text; cid text; picked text;
BEGIN
 org:=public.koala_practice_model_duty(office,person);
 IF org IS NULL THEN RETURN false; END IF;
 IF choice IS NOT NULL THEN
   SELECT m."connectionId",m."modelId" INTO cid,picked FROM public.koala_company_models m
   WHERE m."organizationId"=org AND (public.koala_model_resource(m."connectionId",m."modelId")=choice OR
     (m."connectionId"=choice AND NOT EXISTS (SELECT 1 FROM public.koala_company_models other
       WHERE other."connectionId"=choice AND other."modelId"<>m."modelId")));
   IF NOT FOUND THEN RETURN false; END IF;
 END IF;
 UPDATE public.organization_model_connections SET "forPractices"=false
   WHERE "organizationId"=org AND "forPractices" AND id IS DISTINCT FROM cid;
 IF cid IS NOT NULL THEN
   UPDATE public.organization_model_connections SET "forPractices"=true,"practiceModelId"=picked WHERE id=cid;
   UPDATE public.organization SET "practiceModelNoticeAt"=NULL WHERE id=org;
 END IF;
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION koala_designated_practice_model(practice text)
RETURNS TABLE(id text,provider text,"modelId" text,label text,"supportsImages" boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c.id,c.provider,c."practiceModelId",c.label,
    c."practiceModelId"=c."modelId" AND c."supportsImages" FROM public.koala_practices p
  JOIN public.spaces s ON s.id=p."spaceId" AND s."deletingAt" IS NULL
  JOIN public.organization_model_connections c ON c."organizationId"=s."organizationId" AND c."forPractices"
  WHERE p.id=practice AND s.id=NULLIF(current_setting('app.space_id',true),'')
    AND p.id IN (SELECT public.koala_practice_chat_visible())
$$;
-- Only the trusted service can check a designated payer's actual authentication and endpoint.
-- The delegate's HTTP menu receives only the ID and label of admitted models.
CREATE FUNCTION koala_practice_model_candidates(office text,person text)
RETURNS TABLE(id text,"connectionId" text,provider text,"modelId" text,label text,selected boolean,
  "secretId" text,ciphertext text) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.koala_model_resource(c.id,m."modelId"),c.id,c.provider,m."modelId",c.label || ' · ' || m."modelId",
   c."practiceModelId" IS NOT DISTINCT FROM m."modelId",c."secretId",c.ciphertext
 FROM public.organization_model_connections c JOIN public.koala_company_models m ON m."connectionId"=c.id
 WHERE c."organizationId"=public.koala_practice_model_duty(office,person)
 ORDER BY c.label,c.id,m."modelId"
$$;
REVOKE ALL ON FUNCTION koala_practice_model_candidates(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_practice_model_candidates(text,text) TO rakazo_app;
COMMIT;
