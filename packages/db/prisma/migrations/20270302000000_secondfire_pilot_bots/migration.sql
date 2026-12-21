-- Pilot is off for every bot until someone who manages it turns it on.
-- Purely additive: the previous release never reads these tables.
BEGIN;

CREATE TABLE secondfire_pilot_bots (
  space_id text NOT NULL,
  bot_id text NOT NULL,
  -- Who turned Pilot on. Leaving the space turns it off again.
  user_id text NOT NULL,
  -- A new value each time Pilot is turned on. Older confirmations stop working.
  activation text NOT NULL DEFAULT gen_random_uuid()::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, bot_id),
  FOREIGN KEY (bot_id, space_id) REFERENCES bots(id, "spaceId") ON DELETE CASCADE,
  FOREIGN KEY (space_id, user_id) REFERENCES space_members("spaceId", "userId") ON DELETE CASCADE
);

-- The activation each confirmation was asked under.
CREATE TABLE secondfire_pilot_confirmations (
  effect_id text PRIMARY KEY REFERENCES external_effects(id) ON DELETE CASCADE,
  space_id text NOT NULL,
  bot_id text NOT NULL,
  activation text NOT NULL
);

ALTER TABLE secondfire_pilot_bots ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_bots FORCE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_confirmations FORCE ROW LEVEL SECURITY;

-- Every member's run reads the bot's choice. Choices change through the system role.
CREATE POLICY secondfire_pilot_bots_tenant ON secondfire_pilot_bots FOR SELECT
  USING (space_id = NULLIF(current_setting('app.space_id', true), ''));

CREATE POLICY secondfire_pilot_bots_system ON secondfire_pilot_bots
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

CREATE POLICY secondfire_pilot_confirmations_tenant ON secondfire_pilot_confirmations FOR SELECT
  USING (space_id = NULLIF(current_setting('app.space_id', true), ''));

-- The worker records a confirmation while it runs for the space: only for an
-- action of that bot and person, asked during the bot's current activation.
CREATE POLICY secondfire_pilot_confirmations_insert ON secondfire_pilot_confirmations FOR INSERT
  WITH CHECK (
    space_id = NULLIF(current_setting('app.space_id', true), '')
    AND EXISTS (
      SELECT 1 FROM external_effects e
      JOIN runs r ON r.id = e."runId" AND r."spaceId" = e."spaceId"
      JOIN secondfire_pilot_bots p ON p.space_id = e."spaceId" AND p.bot_id = r."botId"
      WHERE e.id = secondfire_pilot_confirmations.effect_id
        AND e."spaceId" = secondfire_pilot_confirmations.space_id
        AND r."botId" = secondfire_pilot_confirmations.bot_id
        AND r."userId" = NULLIF(current_setting('app.user_id', true), '')
        AND p.activation = secondfire_pilot_confirmations.activation
        AND e."createdAt" >= p.created_at
    )
  );

CREATE POLICY secondfire_pilot_confirmations_system ON secondfire_pilot_confirmations
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT, DELETE ON secondfire_pilot_bots TO rakazo_app;
GRANT SELECT, INSERT ON secondfire_pilot_confirmations TO rakazo_app;

COMMIT;
