-- Koala fork: direct outcome bounds remain indexable behind restrictive visibility policies.
CREATE INDEX CONCURRENTLY IF NOT EXISTS koala_away_access_range_idx ON runs
  ("spaceId", "userId", "completedAt" DESC, id DESC);
