BEGIN;

CREATE TABLE koala_model_decisions (
  id text PRIMARY KEY,
  "userId" text,
  "spaceId" text,
  "botId" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  purpose text NOT NULL,
  "toolName" text,
  "dataClass" text NOT NULL,
  destination text NOT NULL,
  "requestedProvider" text NOT NULL,
  "requestedModel" text NOT NULL,
  "usedProvider" text,
  "usedModel" text,
  excluded jsonb NOT NULL DEFAULT '[]',
  outcome text NOT NULL CHECK (outcome IN ('denied','started','completed','failed')),
  reason text,
  "durationMs" bigint,
  "inputTokens" bigint,
  "outputTokens" bigint,
  "costUsd" numeric
);
CREATE INDEX koala_model_decisions_space_time ON koala_model_decisions ("spaceId", "createdAt");
ALTER TABLE koala_model_decisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_model_decisions_read ON koala_model_decisions FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true),'')
  AND ("userId" = NULLIF(current_setting('app.user_id',true),'')
    OR koala_company_role("spaceId") IN ('owner','companyAdmin'))
);
CREATE POLICY koala_model_decisions_system ON koala_model_decisions USING ((SELECT app_rls_bypass()));
SELECT koala_refresh_barriers(ARRAY['koala_model_decisions']);
-- The catalog helper can add a tenant-wide write policy to a new bot table.
-- Only the service that records a decision may insert, change or delete evidence.
CREATE POLICY koala_model_decisions_write ON koala_model_decisions AS RESTRICTIVE FOR INSERT WITH CHECK ((SELECT app_rls_bypass()));
CREATE POLICY koala_model_decisions_update ON koala_model_decisions AS RESTRICTIVE FOR UPDATE USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
CREATE POLICY koala_model_decisions_delete ON koala_model_decisions AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()));
CREATE POLICY koala_model_decisions_reader ON koala_model_decisions AS RESTRICTIVE FOR SELECT USING (
  (SELECT app_rls_bypass()) OR ("spaceId" = NULLIF(current_setting('app.space_id',true),'')
  AND ("userId" = NULLIF(current_setting('app.user_id',true),'') OR koala_company_role("spaceId") IN ('owner','companyAdmin')))
);
COMMIT;
