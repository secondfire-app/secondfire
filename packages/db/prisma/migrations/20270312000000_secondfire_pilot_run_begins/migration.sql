-- A run is a Pilot run from the moment it starts: its row exists before it uses a computer, with
-- an empty computer and boot, and takes them once it does. Only a permission changes: no object
-- is added, so the rollback of the database names still knows every object it finds.
GRANT UPDATE ON secondfire_pilot_runs TO rakazo_app;
