-- The computer that Pilot has for itself during a job of this run: which job, and where it is. A row outlives
-- the permission of its job, so the end still finds it after a no.
ALTER TABLE secondfire_pilot_runs ADD COLUMN browser JSONB;
-- A Stop asks whether a job ever had one beside the start it turns off. Empty for as long as Pilot is off.
CREATE INDEX secondfire_pilot_runs_browser ON secondfire_pilot_runs (computer_id, boot) WHERE browser IS NOT NULL;
