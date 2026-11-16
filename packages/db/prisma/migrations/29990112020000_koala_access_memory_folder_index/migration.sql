-- Koala fork: deletion keeps a tombstone without scanning all folder associations.
CREATE INDEX CONCURRENTLY IF NOT EXISTS koala_access_memory_folders_bot_idx ON koala_access_memory_folders ("spaceId","botId");
