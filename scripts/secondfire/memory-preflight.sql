-- Run against Secondfire with access to all organizations. Never treat hidden rows as zero.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL row_security = off;
SELECT
  (SELECT count(*) FROM secondfire_organization_memory_migrations
    WHERE phase = 'running' OR (direction = 'to_arkbrain' AND phase = 'stopped'
      AND (tenant_checked OR restart_import))) AS unfinished_moves,
  (SELECT count(*) FROM secondfire_organization_memory_connections
    WHERE status IN ('migrating', 'migrating_back')
       OR (status = 'active' AND revision <> synced_revision)) AS unsettled,
  (SELECT count(*) FROM secondfire_arkbrain_space_seeds) AS space_seeds,
  (SELECT count(*) FROM secondfire_arkbrain_bot_seeds) AS bot_seeds,
  (SELECT count(*) FROM secondfire_arkbrain_event_purges) AS purges;
ROLLBACK;
