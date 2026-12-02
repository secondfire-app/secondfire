-- Koala: a delegate acts personally for one authorized action. Each Postiz connection
-- is tied to one immutable external workspace and one social profile.
BEGIN;
CREATE TABLE koala_postiz_profiles (
  "serverId" text PRIMARY KEY REFERENCES mcp_servers(id) ON DELETE CASCADE,
  "organizationId" text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  "externalWorkspaceId" text NOT NULL CHECK (length("externalWorkspaceId") BETWEEN 1 AND 160),
  "externalProfileId" text NOT NULL CHECK (length("externalProfileId") BETWEEN 1 AND 160),
  UNIQUE ("organizationId","externalWorkspaceId","externalProfileId"),
  UNIQUE ("organizationId","serverId")
);
CREATE TABLE koala_operational_delegations (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "organizationId" text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  "userId" text NOT NULL,
  action text NOT NULL CHECK (action IN ('postiz_connect','practice_model')),
  "serverId" text,
  "grantedBy" text NOT NULL,
  "grantedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "expiresAt" timestamptz,
  "revokedAt" timestamptz,
  "revokedBy" text,
  CHECK ((action='postiz_connect')=("serverId" IS NOT NULL)),
  CHECK (("revokedAt" IS NULL)=("revokedBy" IS NULL)),
  FOREIGN KEY ("organizationId","serverId") REFERENCES koala_postiz_profiles("organizationId","serverId") ON DELETE CASCADE,
  FOREIGN KEY ("organizationId","userId") REFERENCES member("organizationId","userId") ON DELETE CASCADE
);
CREATE UNIQUE INDEX koala_operational_active ON koala_operational_delegations
  ("organizationId","userId",action,"serverId") NULLS NOT DISTINCT WHERE "revokedAt" IS NULL;
CREATE TABLE koala_levels_audit (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "organizationId" text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  actor text NOT NULL,
  action text NOT NULL,
  target text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX koala_levels_audit_org_time ON koala_levels_audit ("organizationId","createdAt");
ALTER TABLE koala_postiz_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_operational_delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_levels_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_postiz_system ON koala_postiz_profiles USING ((SELECT app_rls_bypass()));
CREATE POLICY koala_delegation_system ON koala_operational_delegations USING ((SELECT app_rls_bypass()));
CREATE POLICY koala_audit_system ON koala_levels_audit USING ((SELECT app_rls_bypass()));
CREATE POLICY koala_postiz_admin_read ON koala_postiz_profiles FOR SELECT USING (app_manage_organization_item("organizationId"));
CREATE POLICY koala_delegation_read ON koala_operational_delegations FOR SELECT USING (
  app_manage_organization_item("organizationId") OR
  (app_organization_item("organizationId") AND "userId"=NULLIF(current_setting('app.user_id',true),'')));
CREATE POLICY koala_audit_read ON koala_levels_audit FOR SELECT USING (app_manage_organization_item("organizationId"));
GRANT SELECT, INSERT, UPDATE, DELETE ON koala_postiz_profiles,koala_operational_delegations TO rakazo_app;
GRANT SELECT, INSERT ON koala_levels_audit TO rakazo_app;
COMMIT;
