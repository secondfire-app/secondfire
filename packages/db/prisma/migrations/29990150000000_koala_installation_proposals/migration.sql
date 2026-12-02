BEGIN;
CREATE TABLE koala_installation_proposals (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "spaceId" text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  "userId" text NOT NULL, "botId" text, "runId" text,
  kind text NOT NULL CHECK(kind IN ('plugin','mcp','api','graphql','skill')),
  name text NOT NULL, source text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','installed','refused')),
  "decidedBy" text,"installId" text,"createdAt" timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX koala_installation_office ON koala_installation_proposals("spaceId",status);
CREATE UNIQUE INDEX koala_installation_pending ON koala_installation_proposals("spaceId","userId",kind,source) WHERE status='pending';
ALTER TABLE koala_installation_proposals ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_installation_metadata ON koala_installation_proposals USING ((SELECT app_rls_bypass()));
GRANT SELECT,INSERT,UPDATE ON koala_installation_proposals TO rakazo_app;
-- A member granted read/use of an account must not gain the original permissive write policy.
-- Signed credential services recheck management or the exact delegated OAuth operation themselves.
DO $$ DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['connections','mcp_servers','capability_installs'] LOOP
    EXECUTE format('CREATE POLICY koala_org_add ON %I AS RESTRICTIVE FOR INSERT WITH CHECK ("organizationId" IS NULL
      OR app_rls_bypass() OR koala_procedure_organization_manager("organizationId"))',tab);
    EXECUTE format('CREATE POLICY koala_org_change ON %I AS RESTRICTIVE FOR UPDATE USING ("organizationId" IS NULL
      OR app_rls_bypass() OR koala_procedure_organization_manager("organizationId")) WITH CHECK ("organizationId" IS NULL
      OR app_rls_bypass() OR koala_procedure_organization_manager("organizationId"))',tab);
    EXECUTE format('CREATE POLICY koala_org_remove ON %I AS RESTRICTIVE FOR DELETE USING ("organizationId" IS NULL
      OR app_rls_bypass() OR koala_procedure_organization_manager("organizationId"))',tab);
  END LOOP;
END $$;
CREATE FUNCTION koala_site_agent_assignment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE bot text; login text; office text;
BEGIN
  IF TG_OP='DELETE' THEN bot:=OLD."botId";login:=OLD."loginId"; ELSE bot:=NEW."botId";login:=NEW."loginId"; END IF;
  SELECT b."spaceId" INTO office FROM public.bots b WHERE b.id=bot;
  IF TG_OP='DELETE' THEN
    DELETE FROM public.koala_level_grants WHERE "spaceId"=office AND kind='site' AND resource=login AND recipient='agent' AND who=bot;
  ELSIF office IS NOT NULL THEN
    INSERT INTO public.koala_level_resources VALUES(office,'site',login) ON CONFLICT DO NOTHING;
    INSERT INTO public.koala_level_grants VALUES(office,'site',login,'agent',bot) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION koala_site_agent_assignment() FROM PUBLIC;
CREATE TRIGGER koala_site_assignment AFTER INSERT OR DELETE ON organization_login_grants FOR EACH ROW EXECUTE FUNCTION koala_site_agent_assignment();
INSERT INTO koala_level_resources SELECT DISTINCT b."spaceId",'site',g."loginId" FROM organization_login_grants g JOIN bots b ON b.id=g."botId" ON CONFLICT DO NOTHING;
INSERT INTO koala_level_grants SELECT b."spaceId",'site',g."loginId",'agent',b.id FROM organization_login_grants g JOIN bots b ON b.id=g."botId" ON CONFLICT DO NOTHING;
COMMIT;
