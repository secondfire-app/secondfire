-- Koala fork: one concurrent index per migration; no surrounding transaction.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS koala_access_boundary_name ON koala_access_boundaries("spaceId",lower(name));
