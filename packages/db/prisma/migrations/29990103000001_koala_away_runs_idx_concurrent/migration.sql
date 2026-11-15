CREATE INDEX CONCURRENTLY IF NOT EXISTS "koala_away_runs_idx" ON runs
  ("spaceId", "userId", (CASE WHEN status IN ('waiting_input', 'waiting_takeover') THEN "updatedAt" ELSE "completedAt" END) DESC, id DESC)
  WHERE status IN ('completed', 'failed', 'waiting_input', 'waiting_takeover');
