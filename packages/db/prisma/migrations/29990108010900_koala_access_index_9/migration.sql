-- Koala fork: one concurrent index per migration; no surrounding transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS koala_access_notice_person ON koala_access_notices("spaceId","userId");
