CREATE TABLE koala_restricted_memory_threads (
  thread_id text PRIMARY KEY REFERENCES threads (id) ON DELETE CASCADE
);

ALTER TABLE koala_restricted_memory_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_restricted_memory_threads FORCE ROW LEVEL SECURITY;

CREATE POLICY koala_restricted_memory_threads_visible ON koala_restricted_memory_threads
  FOR SELECT USING (EXISTS (SELECT FROM threads WHERE id = thread_id));
CREATE POLICY koala_restricted_memory_threads_write ON koala_restricted_memory_threads
  FOR ALL USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT, UPDATE ON koala_restricted_memory_threads TO rakazo_app;

CREATE TABLE koala_arkbrain_bot_seeds (
  bot_id text PRIMARY KEY REFERENCES bots (id) ON DELETE CASCADE,
  author_id text NOT NULL,
  organization_id text NOT NULL REFERENCES organization (id) ON DELETE CASCADE
);

ALTER TABLE koala_arkbrain_bot_seeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_arkbrain_bot_seeds FORCE ROW LEVEL SECURITY;
CREATE POLICY koala_arkbrain_bot_seeds_system ON koala_arkbrain_bot_seeds
  USING ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, DELETE ON koala_arkbrain_bot_seeds TO rakazo_app;

UPDATE koala_organization_memory_connections SET revision = revision + 1 WHERE status = 'active';
