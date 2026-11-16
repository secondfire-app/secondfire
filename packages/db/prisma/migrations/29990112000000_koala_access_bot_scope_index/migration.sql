-- Koala fork: supports the same-company foreign key of historical memory folders.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS koala_access_bots_space_id_idx ON bots ("spaceId",id);
