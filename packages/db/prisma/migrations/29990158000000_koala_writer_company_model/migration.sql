BEGIN;
-- Existing switches keep collecting notes. No personal preference is an administrative assignment.
DROP TRIGGER koala_memory_writer_needs_model ON koala_memory_writer_settings;
ALTER TABLE koala_memory_writer_settings
  ADD COLUMN "companyConnectionId" text,
  ADD COLUMN "companyModelId" text,
  ADD CONSTRAINT koala_writer_named_model FOREIGN KEY ("companyConnectionId","companyModelId")
    REFERENCES koala_company_models ("connectionId","modelId") MATCH FULL ON DELETE SET NULL;
UPDATE koala_memory_writer_settings SET "modelUserId"=NULL WHERE "modelUserId" IS NOT NULL;

-- A previous server may have exhausted its retries while waiting for the old personal payer.
UPDATE koala_memory_writer_due SET status='waiting',attempts=0,"startedAt"=NULL,"dueAt"=now(),error=NULL
WHERE status='failed' AND error IN (
  'Chi ha acceso lo scrittore non ha un modello collegato.',
  'Nessuna connessione al modello: lo scrittore va riacceso da chi presta la sua.'
);

CREATE OR REPLACE FUNCTION koala_memory_writer_needs_model() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  -- PostgreSQL clears the pair when a model retires. Recreating it requires a new confirmation.
  IF TG_OP='UPDATE' AND NEW."companyConnectionId" IS NULL AND pg_trigger_depth()>1 THEN RETURN NEW; END IF;
  IF NEW.enabled AND NOT EXISTS (
    SELECT 1 FROM public.koala_company_models m JOIN public.spaces s ON s."organizationId"=m."organizationId"
    WHERE s.id=NEW."spaceId" AND s."deletingAt" IS NULL AND m."connectionId"=NEW."companyConnectionId"
      AND m."modelId"=NEW."companyModelId"
  ) THEN RAISE EXCEPTION 'koala_memory_writer_needs_model' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER koala_memory_writer_needs_model BEFORE INSERT OR UPDATE OF enabled,"companyConnectionId","companyModelId"
  ON koala_memory_writer_settings FOR EACH ROW EXECUTE FUNCTION koala_memory_writer_needs_model();

-- Service-only: test every actual reader and, for an agent chat, that agent's own grant.
CREATE FUNCTION koala_writer_model_available(office text,cid text,model text,readers text[],agent text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.app_rls_bypass() AND cardinality(readers)>0 AND EXISTS (
   SELECT 1 FROM public.koala_memory_writer_settings s JOIN public.koala_company_models m
     ON m."connectionId"=s."companyConnectionId" AND m."modelId"=s."companyModelId"
   WHERE s."spaceId"=office AND s.enabled AND m."connectionId"=cid AND m."modelId"=model)
 AND NOT EXISTS (SELECT 1 FROM unnest(readers) p WHERE NOT public.koala_level_granted(office,'model',public.koala_model_resource(cid,model),p))
 AND (agent IS NULL OR EXISTS (SELECT 1 FROM public.koala_level_grants g WHERE g."spaceId"=office
   AND g.kind='model' AND g.resource=public.koala_model_resource(cid,model) AND g.recipient='agent' AND g.who=agent))
$$;
REVOKE ALL ON FUNCTION koala_writer_model_available(text,text,text,text[],text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_writer_model_available(text,text,text,text[],text) TO rakazo_app;
COMMIT;
