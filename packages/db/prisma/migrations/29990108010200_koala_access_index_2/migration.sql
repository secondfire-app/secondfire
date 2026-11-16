-- Koala fork: one concurrent index per migration; no surrounding transaction.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS koala_access_team_leader ON koala_access_team_members("teamId") WHERE "isLeader";
