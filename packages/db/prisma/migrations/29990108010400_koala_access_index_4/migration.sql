-- Koala fork: one concurrent index per migration; no surrounding transaction.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS koala_access_grant_recipient ON koala_access_grants("botId",recipient,"teamId","userId") NULLS NOT DISTINCT;
