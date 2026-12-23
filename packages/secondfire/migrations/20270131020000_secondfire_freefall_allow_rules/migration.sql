-- Per-user, per-bot standing approvals for Freefall computer actions inside a Space.
-- Purely additive so the previous release keeps running during deploy.

BEGIN;

CREATE TABLE secondfire_freefall_allow_rules (
  space_id text NOT NULL,
  user_id text NOT NULL,
  bot_id text NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  action_kind text NOT NULL CHECK (action_kind IN (
    'shell',
    'write_file',
    'computer_act',
    'open_path',
    'launch_app',
    'browser_navigate',
    'browser_act',
    'render_plot'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, user_id, bot_id, action_kind),
  FOREIGN KEY (space_id, user_id) REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE
);

CREATE INDEX secondfire_freefall_allow_rules_space_user_idx
  ON secondfire_freefall_allow_rules (space_id, user_id);

ALTER TABLE secondfire_freefall_allow_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_freefall_allow_rules FORCE ROW LEVEL SECURITY;

CREATE POLICY secondfire_freefall_allow_rules_tenant ON secondfire_freefall_allow_rules
  USING (
    space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), '')
  )
  WITH CHECK (
    space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), '')
  );

CREATE POLICY secondfire_freefall_allow_rules_system ON secondfire_freefall_allow_rules
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT, UPDATE, DELETE ON secondfire_freefall_allow_rules TO rakazo_app;

COMMIT;
