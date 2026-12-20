BEGIN;

CREATE TABLE secondfire_freefall_temporary (
  space_id text NOT NULL,
  user_id text NOT NULL,
  bot_id text NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  grant_id text PRIMARY KEY,
  target text NOT NULL CHECK (target = 'browser' OR target LIKE 'https://%' OR target LIKE 'http://%'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (space_id, user_id, bot_id, run_id, target),
  FOREIGN KEY (space_id, user_id) REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE
);

ALTER TABLE secondfire_freefall_temporary ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_freefall_temporary FORCE ROW LEVEL SECURITY;

CREATE POLICY secondfire_freefall_temporary_tenant ON secondfire_freefall_temporary
  USING (
    space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), '')
  )
  WITH CHECK (
    space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), '')
  );

CREATE POLICY secondfire_freefall_temporary_system ON secondfire_freefall_temporary
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT, UPDATE, DELETE ON secondfire_freefall_temporary TO rakazo_app;

COMMIT;
