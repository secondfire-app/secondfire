-- Koala fork: one concurrent index per migration; no surrounding transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS koala_access_privacy_latest ON koala_access_privacy_history("spaceId","createdAt" DESC,id DESC);
