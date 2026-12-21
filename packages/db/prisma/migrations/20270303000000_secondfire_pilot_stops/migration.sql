-- The outcome of each Pilot Stop, so a repeated Stop request reads it again.
-- Purely additive: the previous release never reads this table.
BEGIN;

CREATE TABLE secondfire_pilot_stops (
  run_id text PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
  space_id text NOT NULL,
  -- The Stop request, named by the client. A retry with the same id stops nothing new.
  stop_id text NOT NULL,
  state text NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'stopped', 'unconfirmed')),
  command_started boolean NOT NULL DEFAULT false,
  -- The supervisor process that confirmed it. A restart forgets every Stop.
  boot text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX secondfire_pilot_stops_request ON secondfire_pilot_stops (space_id, stop_id);

ALTER TABLE secondfire_pilot_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_pilot_stops FORCE ROW LEVEL SECURITY;

CREATE POLICY secondfire_pilot_stops_tenant ON secondfire_pilot_stops
  USING (space_id = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK (space_id = NULLIF(current_setting('app.space_id', true), ''));

CREATE POLICY secondfire_pilot_stops_system ON secondfire_pilot_stops
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT, UPDATE ON secondfire_pilot_stops TO rakazo_app;

COMMIT;
