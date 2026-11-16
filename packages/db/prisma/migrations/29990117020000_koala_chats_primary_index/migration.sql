-- Koala fork: one principal conversation, any number of personal conversations.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS koala_chats_primary_bot_key ON threads("botId") WHERE "isPrimary" AND "botId" IS NOT NULL;
