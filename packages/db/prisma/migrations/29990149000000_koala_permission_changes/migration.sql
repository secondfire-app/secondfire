-- A worker that already assembled private context must stop before another external use when
-- its authorizations change. Revision numbers contain no user or resource identifiers.
BEGIN;
GRANT EXECUTE ON FUNCTION koala_procedure_organization_manager(text) TO rakazo_app;
CREATE TABLE koala_permission_revisions (
  "spaceId" text PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
  revision bigint NOT NULL CHECK (revision>0)
);
ALTER TABLE koala_permission_revisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_revision_read ON koala_permission_revisions FOR SELECT USING (app_rls_bypass());
GRANT SELECT ON koala_permission_revisions TO rakazo_app;
CREATE FUNCTION koala_permissions_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE item jsonb; office text; organization text;
BEGIN
  item:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  office:=item->>'spaceId';
  organization:=item->>'organizationId';
  IF office IS NULL AND organization IS NULL AND item->>'teamId' IS NOT NULL THEN
    SELECT t."spaceId" INTO office FROM public.koala_agent_teams t WHERE t.id=item->>'teamId';
  END IF;
  INSERT INTO public.koala_permission_revisions ("spaceId",revision)
    SELECT s.id,1 FROM public.spaces s WHERE s.id=office OR (office IS NULL AND s."organizationId"=organization)
    ORDER BY s.id ON CONFLICT ("spaceId") DO UPDATE SET revision=public.koala_permission_revisions.revision+1;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION koala_permissions_changed() FROM PUBLIC;
DO $$ DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['koala_level_grants','koala_level_resources','koala_access_grants','koala_access_team_members',
    'koala_chats_shares','koala_chats_exits','koala_agent_team_members','koala_shared_knowledge','koala_operational_delegations',
    'koala_access_memory_folders','space_members','member']
  LOOP
    EXECUTE format('CREATE TRIGGER koala_refresh_permissions AFTER INSERT OR UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION koala_permissions_changed()',tab);
  END LOOP;
END $$;
CREATE TRIGGER koala_model_removed AFTER DELETE OR UPDATE OF "secretId","modelId" ON organization_model_connections
  FOR EACH ROW EXECUTE FUNCTION koala_permissions_changed();
CREATE TRIGGER koala_app_removed AFTER DELETE OR UPDATE OF status,"secretId" ON connections
  FOR EACH ROW EXECUTE FUNCTION koala_permissions_changed();
CREATE TRIGGER koala_server_removed AFTER DELETE OR UPDATE OF enabled,endpoint ON mcp_servers
  FOR EACH ROW EXECUTE FUNCTION koala_permissions_changed();
COMMIT;
