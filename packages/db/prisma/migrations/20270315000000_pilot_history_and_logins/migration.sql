-- What Pilot did, for the people who can already read the conversation it did it in, and the saved
-- logins one person let one bot use without asking again. Purely additive: the previous release
-- reads neither. The names leave the brand out for the reason given in 20270313000000_pilot_work.
BEGIN;

CREATE TABLE pilot_history (
  -- For something a card asked about, the confirmation itself: one yes is one line.
  id text PRIMARY KEY,
  space_id text NOT NULL,
  -- It goes with the conversation and with the work.
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  bot_id text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  site text NOT NULL,
  action text NOT NULL,
  -- The name of the control, never what was written in it.
  control text NOT NULL DEFAULT '',
  -- 'started' until the end is known. One that stays so is an end nobody knows.
  result text NOT NULL,
  -- Which kind of yes it had, whose, and when.
  consent text NOT NULL CHECK (consent IN ('job', 'step', 'always')),
  confirmed_by text NOT NULL,
  confirmed_at timestamptz NOT NULL
);

CREATE INDEX pilot_history_thread ON pilot_history (thread_id, at);
CREATE INDEX pilot_history_run ON pilot_history (run_id);
CREATE INDEX pilot_history_site ON pilot_history (space_id, bot_id, site, at);

ALTER TABLE pilot_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot_history FORCE ROW LEVEL SECURITY;
CREATE POLICY pilot_history_tenant ON pilot_history
  USING (space_id = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK (space_id = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY pilot_history_system ON pilot_history
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, UPDATE, DELETE ON pilot_history TO rakazo_app;

CREATE TABLE pilot_logins (
  id text PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  bot_id text NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  -- The login as it was on the card. Any later change to it asks again.
  credential_id text NOT NULL REFERENCES vault_credentials(id) ON DELETE CASCADE,
  saved_at timestamptz NOT NULL,
  site text NOT NULL,
  -- Turning Pilot off, or off and on, ends it.
  activation text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (space_id, user_id, bot_id, credential_id)
);

CREATE INDEX pilot_logins_user ON pilot_logins (user_id);
CREATE INDEX pilot_logins_bot ON pilot_logins (bot_id);
CREATE INDEX pilot_logins_credential ON pilot_logins (credential_id);

ALTER TABLE pilot_logins ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot_logins FORCE ROW LEVEL SECURITY;
CREATE POLICY pilot_logins_tenant ON pilot_logins
  USING (space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), ''))
  WITH CHECK (space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY pilot_logins_system ON pilot_logins
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, UPDATE, DELETE ON pilot_logins TO rakazo_app;

COMMIT;
