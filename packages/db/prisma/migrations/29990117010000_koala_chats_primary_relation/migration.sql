-- Koala fork: preserve Prisma's singular Bot.thread relation for unattended work.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "threads_primaryBotId_key" ON threads("primaryBotId");
