-- The company explicitly selects the connection that pays for its practice chats.
-- No existing personal credential or member preference is promoted to a company credential.
BEGIN;
ALTER TABLE organization_model_connections ADD COLUMN "forPractices" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX koala_one_practice_model_per_organization
  ON organization_model_connections ("organizationId") WHERE "forPractices";
ALTER TABLE organization ADD COLUMN "practiceModelNoticeAt" TIMESTAMP(3);
COMMIT;
