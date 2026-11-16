-- Koala fork: one concurrent index per migration; no surrounding transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS koala_access_grant_boundary ON koala_access_grants("spaceId","boundaryId");
