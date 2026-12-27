-- How a site knows that Pilot signed in there, so that the next job of the same bot need not do it again.
-- Purely additive: the previous release does not read it. The name leaves the brand out for the
-- reason given in 20270313000000_pilot_work.
BEGIN;

CREATE TABLE pilot_sign_ins (
  -- One saved login chosen for one bot. Taking it from the bot, or removing either, removes this.
  link_id text PRIMARY KEY REFERENCES vault_credential_bots(id) ON DELETE CASCADE,
  space_id text NOT NULL,
  bot_id text NOT NULL,
  user_id text NOT NULL,
  -- The login as it was. Any later change to it ends this.
  saved_at timestamptz NOT NULL,
  -- Turning Pilot off, or off and on, ends it.
  activation text NOT NULL,
  -- The last job that signed in with it, or was given this. No other one may write here, or take this away.
  job text NOT NULL,
  -- Sealed as the login itself is. Nothing but a Pilot job ever opens it. Empty until that job ended for sure.
  ciphertext text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (space_id, bot_id) REFERENCES secondfire_pilot_bots(space_id, bot_id) ON DELETE CASCADE
);

CREATE INDEX pilot_sign_ins_bot ON pilot_sign_ins (space_id, bot_id);

ALTER TABLE pilot_sign_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot_sign_ins FORCE ROW LEVEL SECURITY;
CREATE POLICY pilot_sign_ins_tenant ON pilot_sign_ins
  USING (space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), ''))
  WITH CHECK (space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY pilot_sign_ins_system ON pilot_sign_ins
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, UPDATE, DELETE ON pilot_sign_ins TO rakazo_app;

COMMIT;
