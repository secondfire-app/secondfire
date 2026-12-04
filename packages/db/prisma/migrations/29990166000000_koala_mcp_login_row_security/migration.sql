BEGIN;

-- OAuth clients can be shared or anonymous. Tokens and signing keys are
-- protocol state. Only the explicit system context may read or write it.
ALTER TABLE "oauthClient" ENABLE ROW LEVEL SECURITY;
CREATE POLICY oauth_client_system ON "oauthClient"
  USING ((SELECT app_rls_bypass()));

ALTER TABLE "oauthRefreshToken" ENABLE ROW LEVEL SECURITY;
CREATE POLICY oauth_refresh_token_system ON "oauthRefreshToken"
  USING ((SELECT app_rls_bypass()));

ALTER TABLE "oauthAccessToken" ENABLE ROW LEVEL SECURITY;
CREATE POLICY oauth_access_token_system ON "oauthAccessToken"
  USING ((SELECT app_rls_bypass()));

ALTER TABLE "jwks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY jwks_system ON "jwks"
  USING ((SELECT app_rls_bypass()));

-- A run can check its user's grants. The pairing service changes them.
ALTER TABLE "device_grants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY device_grants_owner_read ON "device_grants" FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM "user_devices" d
    WHERE d.id = "device_grants"."deviceId"
      AND d."userId" = NULLIF(current_setting('app.user_id', true), '')
  ));
CREATE POLICY device_grants_system ON "device_grants"
  USING ((SELECT app_rls_bypass()));

ALTER TABLE "ai_data_declines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_data_declines_tenant ON "ai_data_declines"
  USING (
    "userId" = NULLIF(current_setting('app.user_id', true), '')
    AND "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  );
CREATE POLICY ai_data_declines_system ON "ai_data_declines"
  USING ((SELECT app_rls_bypass()));

COMMIT;
