-- Every Pilot Stop request and, for each stopped run, the computers that must confirm it.
-- Purely additive: the previous release never reads these tables.
BEGIN;

-- One row per Stop request in a chat, even one that found nothing: the same id never stops
-- later work.
CREATE TABLE secondfire_pilot_stops (
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  stop_id text NOT NULL,
  space_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, stop_id)
);

-- One row per stopped Pilot run and computer, as the computer stood at Stop. An empty
-- computer_id means there was none to ask, which never counts as confirmed.
CREATE TABLE secondfire_pilot_stop_runs (
  run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  computer_id text NOT NULL,
  thread_id text NOT NULL,
  stop_id text NOT NULL,
  space_id text NOT NULL,
  computer jsonb,
  state text NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'stopped', 'unconfirmed')),
  command_started boolean NOT NULL DEFAULT false,
  -- A command on the person's own device, which this server cannot confirm.
  device boolean NOT NULL DEFAULT false,
  -- The supervisor process that answered: a later process cannot see what an earlier one ran.
  boot text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, computer_id),
  FOREIGN KEY (thread_id, stop_id) REFERENCES secondfire_pilot_stops (thread_id, stop_id)
    ON DELETE CASCADE
);

CREATE INDEX secondfire_pilot_stop_runs_request
  ON secondfire_pilot_stop_runs (thread_id, stop_id);

ALTER TABLE secondfire_pilot_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_stops FORCE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_stop_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_stop_runs FORCE ROW LEVEL SECURITY;

CREATE POLICY secondfire_pilot_stops_tenant ON secondfire_pilot_stops
  USING (space_id = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK (space_id = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY secondfire_pilot_stops_system ON secondfire_pilot_stops
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

CREATE POLICY secondfire_pilot_stop_runs_tenant ON secondfire_pilot_stop_runs
  USING (space_id = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK (space_id = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY secondfire_pilot_stop_runs_system ON secondfire_pilot_stop_runs
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT ON secondfire_pilot_stops TO rakazo_app;
GRANT SELECT, INSERT, UPDATE ON secondfire_pilot_stop_runs TO rakazo_app;

COMMIT;
