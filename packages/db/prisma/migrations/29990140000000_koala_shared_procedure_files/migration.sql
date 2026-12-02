-- Reference files of an organization procedure remain readable. Its versions cover the
-- main document. Keep existing files intact until attachments have an approved version policy.
BEGIN;

CREATE FUNCTION koala_shared_procedure_files_read_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  shared_now boolean := NEW."organizationId" IS NOT NULL AND NEW.source = 'user';
  has_files boolean := COALESCE(NEW.files, '{}'::jsonb) <> '{}'::jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT (shared_now AND has_files) THEN RETURN NEW; END IF;
  ELSE
    IF NOT (shared_now OR (OLD."organizationId" IS NOT NULL AND OLD.source = 'user')) THEN
      RETURN NEW;
    END IF;
    IF NEW.files IS NOT DISTINCT FROM OLD.files AND
      (NOT has_files OR (NEW."organizationId" IS NOT DISTINCT FROM OLD."organizationId"
        AND NEW.source = OLD.source)) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'Gli allegati delle competenze condivise sono in sola lettura.' USING ERRCODE = '42501';
END $$;

CREATE TRIGGER koala_shared_procedure_files_read_only
BEFORE INSERT OR UPDATE OF files, "organizationId", source ON agent_skills
FOR EACH ROW EXECUTE FUNCTION koala_shared_procedure_files_read_only();

COMMIT;
