-- Koala fork: look up an agent's personal conversations without scanning threads.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "threads_botId_idx" ON threads("botId");
