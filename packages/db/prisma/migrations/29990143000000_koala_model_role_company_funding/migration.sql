-- An organization connection and an old personal credential keep separate foreign keys.
BEGIN;
ALTER TABLE "space_model_role_choices" ADD COLUMN "organizationConnectionId" TEXT
  REFERENCES organization_model_connections (id) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "space_model_role_choices" ADD CONSTRAINT "space_model_role_choices_one_payer"
  CHECK (num_nonnulls("credentialId", "creditOfferingId", "organizationConnectionId") <= 1);
CREATE INDEX "space_model_role_choices_organizationConnectionId_idx" ON "space_model_role_choices" ("organizationConnectionId");
DROP INDEX "space_model_role_choices_model_connection_key";
CREATE UNIQUE INDEX "space_model_role_choices_model_connection_key" ON "space_model_role_choices"
  ("spaceId", "userId", role, provider, "modelId", "credentialId", "creditOfferingId", "organizationConnectionId") NULLS NOT DISTINCT;
ALTER TABLE "user_model_role_choices" ADD COLUMN "organizationConnectionId" TEXT
  REFERENCES organization_model_connections (id) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "user_model_role_choices" ADD CONSTRAINT "user_model_role_choices_one_payer"
  CHECK (num_nonnulls("credentialId", "creditOfferingId", "organizationConnectionId") <= 1);
CREATE INDEX "user_model_role_choices_organizationConnectionId_idx" ON "user_model_role_choices" ("organizationConnectionId");
DROP INDEX "user_model_role_choices_model_connection_key";
CREATE UNIQUE INDEX "user_model_role_choices_model_connection_key" ON "user_model_role_choices"
  ("userId", role, provider, "modelId", "credentialId", "creditOfferingId", "organizationConnectionId") NULLS NOT DISTINCT;

-- The function checks membership and the model only. It never returns connection details.
CREATE FUNCTION koala_company_role_model_allowed(connection_id TEXT, person TEXT, space TEXT, provider_id TEXT, model_id TEXT)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_model_connections c
      JOIN public.member m ON m."organizationId" = c."organizationId" AND m."userId" = person
    WHERE c.id = connection_id AND c.provider = provider_id AND c."modelId" = model_id
      AND m.role <> 'guest' AND EXISTS (
        SELECT 1 FROM public.spaces live WHERE live."organizationId" = c."organizationId"
        AND live."isDefault" AND live."deletingAt" IS NULL)
      AND (space IS NULL OR EXISTS (SELECT 1 FROM public.space_members sm
        JOIN public.spaces s ON s.id = sm."spaceId" AND s."deletingAt" IS NULL
        WHERE sm."spaceId" = space AND sm."organizationId" = c."organizationId" AND sm."userId" = person))
      AND (public.app_rls_bypass() OR person = nullif(current_setting('app.user_id', true), '')))
$$;
CREATE FUNCTION koala_guard_role_model() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE space_id text;
BEGIN
  IF NEW."organizationConnectionId" IS NULL THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'space_model_role_choices' THEN space_id := NEW."spaceId"; END IF;
  IF NOT public.koala_company_role_model_allowed(NEW."organizationConnectionId", NEW."userId", space_id, NEW.provider, NEW."modelId") THEN
    RAISE EXCEPTION 'Il modello non appartiene alla tua azienda.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER koala_guard_role_model BEFORE INSERT OR UPDATE ON space_model_role_choices
  FOR EACH ROW EXECUTE FUNCTION koala_guard_role_model();
CREATE TRIGGER koala_guard_role_model BEFORE INSERT OR UPDATE ON user_model_role_choices
  FOR EACH ROW EXECUTE FUNCTION koala_guard_role_model();
COMMIT;
