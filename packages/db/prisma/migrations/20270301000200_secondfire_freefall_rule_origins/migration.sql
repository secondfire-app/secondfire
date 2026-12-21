-- Account rules do not identify the bot or space that prompted the approval.
-- Leave older rules unbound. Deleting a rule also revokes all its bindings.
BEGIN;

CREATE TABLE secondfire_freefall_rule_origins (
  space_id text NOT NULL,
  user_id text NOT NULL,
  bot_id text NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  rule_id text NOT NULL REFERENCES user_action_approval_rules(id) ON DELETE CASCADE,
  PRIMARY KEY (rule_id, space_id, user_id, bot_id),
  FOREIGN KEY (space_id, user_id) REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE
);

ALTER TABLE secondfire_freefall_rule_origins ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_freefall_rule_origins FORCE ROW LEVEL SECURITY;

CREATE POLICY secondfire_freefall_rule_origins_tenant ON secondfire_freefall_rule_origins
  USING (
    space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), '')
  );

CREATE POLICY secondfire_freefall_rule_origins_system ON secondfire_freefall_rule_origins
  USING ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT ON secondfire_freefall_rule_origins TO rakazo_app;

COMMIT;
