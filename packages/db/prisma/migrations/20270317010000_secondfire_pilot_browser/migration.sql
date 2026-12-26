-- The computer that Pilot has for itself during a job of this run: which job, and where it is. A row outlives
-- the permission of its job, so the end still finds it after a no.
ALTER TABLE secondfire_pilot_runs ADD COLUMN browser JSONB;
