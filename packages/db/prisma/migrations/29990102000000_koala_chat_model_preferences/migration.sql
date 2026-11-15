-- Koala fork: one additive table, safe to replay. Existing tables and choices stay unchanged.
BEGIN;

CREATE TABLE IF NOT EXISTS "koala_chat_model_preferences" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL,
  "botId" TEXT REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "groupId" TEXT REFERENCES "chat_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "provider" TEXT,
  "modelId" TEXT,
  "thinkingLevel" TEXT,
  "credentialId" TEXT,
  "modelName" TEXT,
  "unavailableModel" TEXT,
  "noticeId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "koala_chat_model_target_check" CHECK (("botId" IS NULL) <> ("groupId" IS NULL)),
  CONSTRAINT "koala_chat_model_choice_check" CHECK (("provider" IS NULL) = ("modelId" IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "koala_chat_model_preferences_userId_botId_key"
  ON "koala_chat_model_preferences"("userId", "botId");
CREATE UNIQUE INDEX IF NOT EXISTS "koala_chat_model_preferences_userId_groupId_key"
  ON "koala_chat_model_preferences"("userId", "groupId");
CREATE INDEX IF NOT EXISTS "koala_chat_model_preferences_spaceId_userId_idx"
  ON "koala_chat_model_preferences"("spaceId", "userId");
ALTER TABLE "koala_chat_model_preferences" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_chat_model_preferences' AND policyname = 'koala_chat_model_tenant') THEN
    CREATE POLICY koala_chat_model_tenant ON "koala_chat_model_preferences"
      USING ("spaceId" = NULLIF(current_setting('app.space_id', true), '')
         AND "userId" = NULLIF(current_setting('app.user_id', true), ''));
    CREATE POLICY koala_chat_model_system ON "koala_chat_model_preferences"
      USING ((SELECT app_rls_bypass()));
  END IF;
END $$;

COMMIT;
