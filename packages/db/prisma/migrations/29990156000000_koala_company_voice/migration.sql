-- Personal credentials remain encrypted and inactive. No historical key becomes an enterprise grant.
ALTER TABLE user_voice_credentials ADD COLUMN "koalaVoiceModel" text
  CHECK ("koalaVoiceModel" IS NULL OR "koalaVoiceModel" ~ '^[0-9a-f]{64}$');
