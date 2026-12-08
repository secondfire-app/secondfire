BEGIN;

CREATE TABLE koala_appearance (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  agents jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(agents) = 'object')
);

ALTER TABLE koala_appearance ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_appearance FORCE ROW LEVEL SECURITY;
CREATE POLICY koala_appearance_own ON koala_appearance
  USING (user_id = koala_pilot_actor_user())
  WITH CHECK (user_id = koala_pilot_actor_user());
GRANT SELECT, INSERT, UPDATE ON koala_appearance TO rakazo_app;

COMMIT;
