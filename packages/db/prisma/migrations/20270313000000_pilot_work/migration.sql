-- One yes for the normal gestures of one Pilot job, for ten minutes. A kind of its own: no other
-- path reads it, and it opens nothing but that job. Purely additive: the previous release never
-- reads this table. The names leave the brand out: going back past 20270309000000 refuses objects
-- of the brand that it does not know.
BEGIN;

CREATE TABLE pilot_work (
  -- A run has one job at a time, and the job goes with its run.
  run_id text PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
  -- The confirmation it was given with.
  effect_id text NOT NULL REFERENCES external_effects(id) ON DELETE CASCADE,
  space_id text NOT NULL,
  user_id text NOT NULL,
  bot_id text NOT NULL,
  -- The computer, and the start of it. Another start of the same computer is not covered.
  computer_id text NOT NULL,
  boot text NOT NULL,
  -- Turning Pilot off, or off and on, ends it.
  activation text NOT NULL,
  -- The sites a person said yes to, each on a card of its own. No other site is read or touched.
  sites text[] NOT NULL CHECK (cardinality(sites) > 0),
  -- Model calls spent so far, in every session of the job.
  calls integer NOT NULL DEFAULT 0,
  -- What was done, by the name of each control. Never what was typed.
  steps jsonb NOT NULL DEFAULT '[]',
  expires_at timestamptz NOT NULL
);

CREATE INDEX pilot_work_effect ON pilot_work (effect_id);

ALTER TABLE pilot_work ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot_work FORCE ROW LEVEL SECURITY;

CREATE POLICY pilot_work_tenant ON pilot_work
  USING (space_id = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK (space_id = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY pilot_work_system ON pilot_work
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT, UPDATE, DELETE ON pilot_work TO rakazo_app;

COMMIT;
