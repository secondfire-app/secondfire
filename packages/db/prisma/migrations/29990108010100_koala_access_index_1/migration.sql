-- Koala fork: one concurrent index per migration; no surrounding transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS koala_access_team_person ON koala_access_team_members("spaceId","userId","teamId");
