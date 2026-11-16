-- Koala fork: ordinary chat completion/clearing touches updatedAt without editing the agent.
BEGIN;
DROP POLICY IF EXISTS koala_access_manager_update ON bots;
ALTER POLICY koala_access_visibility ON bots WITH CHECK (
  (SELECT app_rls_bypass()) OR koala_company_role("spaceId") IN ('owner','companyAdmin')
  OR (SELECT koala_can_see_bot(id))
);
CREATE OR REPLACE FUNCTION koala_access_guard_bot_update() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT public.app_rls_bypass()
    AND public.koala_company_role(OLD."spaceId") NOT IN ('owner','companyAdmin')
    AND to_jsonb(NEW)-'updatedAt' IS DISTINCT FROM to_jsonb(OLD)-'updatedAt' THEN
    RAISE EXCEPTION 'Only the owner and company administrators can manage agents' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_access_guard_bot_update ON bots;
CREATE TRIGGER koala_access_guard_bot_update BEFORE UPDATE ON bots
  FOR EACH ROW EXECUTE FUNCTION koala_access_guard_bot_update();
COMMIT;
