-- Each Pilot run's computer start, every Pilot Stop request and, for each stopped run, the
-- computer that must confirm it. Purely additive: the previous release never reads these tables.
BEGIN;

-- A run that first used a private computer of its bot alone, and the start of that computer
-- it began on. Its requests name that start; Stop turns off only that start.
CREATE TABLE secondfire_pilot_runs (
  run_id text PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
  space_id text NOT NULL,
  user_id text NOT NULL,
  bot_id text NOT NULL,
  computer_id text NOT NULL,
  computer jsonb NOT NULL,
  boot text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per Stop request in a chat, even one that found nothing: the same id never stops
-- later work.
CREATE TABLE secondfire_pilot_stops (
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  stop_id text NOT NULL,
  space_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, stop_id)
);

-- One row per stopped Pilot run and the computer start it began on, which no work may use
-- again. It lasts as long as its request, even after the run is deleted. An empty
-- computer_id is the person's own device: its commands confirm only by finishing.
CREATE TABLE secondfire_pilot_stop_runs (
  run_id text NOT NULL,
  computer_id text NOT NULL,
  thread_id text NOT NULL,
  stop_id text NOT NULL,
  space_id text NOT NULL,
  bot_id text NOT NULL,
  user_id text,
  computer jsonb,
  boot text,
  state text NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'stopped', 'unconfirmed')),
  command_started boolean NOT NULL DEFAULT false,
  -- A command on the person's own device, which this server cannot turn off.
  device boolean NOT NULL DEFAULT false,
  effect_ids text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, computer_id),
  FOREIGN KEY (thread_id, stop_id) REFERENCES secondfire_pilot_stops (thread_id, stop_id)
    ON DELETE CASCADE
);

CREATE INDEX secondfire_pilot_stop_runs_request
  ON secondfire_pilot_stop_runs (thread_id, stop_id);
CREATE INDEX secondfire_pilot_stop_runs_boot
  ON secondfire_pilot_stop_runs (computer_id, boot);

ALTER TABLE secondfire_pilot_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_stops FORCE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_stop_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_stop_runs FORCE ROW LEVEL SECURITY;

CREATE POLICY secondfire_pilot_runs_tenant ON secondfire_pilot_runs
  USING (space_id = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK (space_id = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY secondfire_pilot_runs_system ON secondfire_pilot_runs
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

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

GRANT SELECT, INSERT ON secondfire_pilot_runs TO rakazo_app;
GRANT SELECT, INSERT ON secondfire_pilot_stops TO rakazo_app;
GRANT SELECT, INSERT, UPDATE ON secondfire_pilot_stop_runs TO rakazo_app;

COMMIT;
