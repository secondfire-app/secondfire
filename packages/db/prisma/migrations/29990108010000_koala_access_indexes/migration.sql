-- Koala fork: one concurrent index per migration; no surrounding transaction.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS koala_access_team_name ON koala_access_teams("spaceId",lower(name));
