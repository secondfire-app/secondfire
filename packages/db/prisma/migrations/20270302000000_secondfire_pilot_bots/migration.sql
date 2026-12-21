-- Pilot is off for every bot until someone who manages it turns it on.
-- Purely additive: the previous release never reads this table.
BEGIN;

CREATE TABLE secondfire_pilot_bots (
  space_id text NOT NULL,
  bot_id text NOT NULL,
  -- Who turned Pilot on. Leaving the space turns it off again.
  user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, bot_id),
  FOREIGN KEY (bot_id, space_id) REFERENCES bots(id, "spaceId") ON DELETE CASCADE,
  FOREIGN KEY (space_id, user_id) REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE
);

ALTER TABLE secondfire_pilot_bots ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_bots FORCE ROW LEVEL SECURITY;

-- Every member's run reads the bot's choice. Writes go through the system role.
CREATE POLICY secondfire_pilot_bots_tenant ON secondfire_pilot_bots FOR SELECT
  USING (space_id = NULLIF(current_setting('app.space_id', true), ''));

CREATE POLICY secondfire_pilot_bots_system ON secondfire_pilot_bots
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT, DELETE ON secondfire_pilot_bots TO rakazo_app;

COMMIT;
