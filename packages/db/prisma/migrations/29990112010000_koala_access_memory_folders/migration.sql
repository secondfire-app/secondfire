-- Koala fork: a rename or deletion must never turn agent memory into company memory.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_access_memory_folders (
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  folder TEXT NOT NULL CHECK (folder<>'' AND folder=lower(normalize(folder,NFC))),
  "agentKey" TEXT NOT NULL,
  "botId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("spaceId",folder,"agentKey"),
  FOREIGN KEY ("spaceId","botId") REFERENCES bots("spaceId",id)
    ON DELETE SET NULL ("botId") ON UPDATE CASCADE
);
CREATE OR REPLACE FUNCTION koala_can_see_memory_folder(target_space TEXT, target_folder TEXT, target_user TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE company_role TEXT := public.koala_company_role(target_space,target_user);
BEGIN
  IF company_role IS NULL THEN RETURN false; END IF;
  IF company_role IN ('owner','companyAdmin') THEN RETURN true; END IF;
  RETURN NOT EXISTS (
    SELECT 1 FROM public.koala_access_memory_folders f
    WHERE f."spaceId"=target_space AND f.folder=lower(normalize(target_folder,NFC))
      AND (f."botId" IS NULL OR NOT COALESCE((public.koala_effective_bot_access(f."botId",target_user)->'boundaries'->>'memory')::boolean,false))
  );
END $$;
REVOKE ALL ON FUNCTION koala_can_see_memory_folder(TEXT,TEXT,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_can_see_memory_folder(TEXT,TEXT,TEXT) TO rakazo_app;
ALTER TABLE koala_access_memory_folders ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename='koala_access_memory_folders' AND policyname='koala_access_memory_folders_system') THEN
    CREATE POLICY koala_access_memory_folders_system ON koala_access_memory_folders USING ((SELECT app_rls_bypass()));
    CREATE POLICY koala_access_memory_folders_tenant ON koala_access_memory_folders FOR SELECT USING (
      "spaceId"=NULLIF(current_setting('app.space_id',true),'') AND koala_company_role("spaceId") IS NOT NULL
    );
    CREATE POLICY koala_access_visibility ON koala_access_memory_folders AS RESTRICTIVE USING (
      (SELECT app_rls_bypass()) OR (SELECT koala_can_see_memory_folder("spaceId",folder))
    );
  END IF;
END $$;
CREATE OR REPLACE FUNCTION koala_remember_memory_folder() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.name<>'' THEN
    INSERT INTO public.koala_access_memory_folders ("spaceId",folder,"agentKey","botId")
      VALUES (NEW."spaceId",lower(normalize(NEW.name,NFC)),NEW.id,NEW.id) ON CONFLICT DO NOTHING;
  END IF;
  IF TG_OP='UPDATE' AND OLD.name<>'' THEN
    INSERT INTO public.koala_access_memory_folders ("spaceId",folder,"agentKey","botId")
      VALUES (NEW."spaceId",lower(normalize(OLD.name,NFC)),NEW.id,NEW.id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION koala_remember_memory_folder() FROM PUBLIC;
DROP TRIGGER IF EXISTS koala_remember_memory_folder ON bots;
CREATE TRIGGER koala_remember_memory_folder AFTER INSERT OR UPDATE OF name ON bots
  FOR EACH ROW EXECUTE FUNCTION koala_remember_memory_folder();
COMMIT;
