-- How a site knows that a person signed in there by themselves, in Pilot's browser. There may be no saved login to
-- tie it to, so it goes with the person, the bot and the site. Purely additive: the previous release does not read
-- it. The name leaves the brand out for the reason given in 20270313000000_pilot_work.
BEGIN;

CREATE TABLE pilot_person_sign_ins (
  space_id text NOT NULL,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  bot_id text NOT NULL,
  site text NOT NULL,
  -- Pilot being on, as it was for the job, and the last job that had this sign-in: no other writes or deletes it.
  activation text NOT NULL,
  job text NOT NULL,
  -- When that job was asked for: of two, the later one has it.
  job_at timestamptz NOT NULL,
  -- Sealed as a saved login is. Nothing but a Pilot job ever opens it. None until that job ends for sure.
  ciphertext text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (space_id, user_id, bot_id, site),
  -- Turning Pilot off for the bot ends it.
  FOREIGN KEY (space_id, bot_id) REFERENCES secondfire_pilot_bots(space_id, bot_id) ON DELETE CASCADE
);

CREATE INDEX pilot_person_sign_ins_bot ON pilot_person_sign_ins (space_id, bot_id);
CREATE INDEX pilot_person_sign_ins_user ON pilot_person_sign_ins (user_id);

ALTER TABLE pilot_person_sign_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot_person_sign_ins FORCE ROW LEVEL SECURITY;
CREATE POLICY pilot_person_sign_ins_tenant ON pilot_person_sign_ins
  USING (space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), ''))
  WITH CHECK (space_id = NULLIF(current_setting('app.space_id', true), '')
    AND user_id = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY pilot_person_sign_ins_system ON pilot_person_sign_ins
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, UPDATE, DELETE ON pilot_person_sign_ins TO rakazo_app;

-- A line that tells what the person did in Pilot's browser, not Pilot.
ALTER TABLE pilot_history ADD COLUMN by_person boolean NOT NULL DEFAULT false;

COMMIT;
