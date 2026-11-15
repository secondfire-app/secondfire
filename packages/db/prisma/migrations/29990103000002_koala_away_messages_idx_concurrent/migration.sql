CREATE INDEX CONCURRENTLY IF NOT EXISTS "koala_away_authored_messages_idx" ON messages
  ("authorUserId", "createdAt", "threadId") WHERE role = 'user';
