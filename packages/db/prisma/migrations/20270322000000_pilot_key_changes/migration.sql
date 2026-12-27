-- While the keys of the vault change, no job may keep or be given what a site knows Pilot by. The one row is there from
-- before the first key changes until all that was kept is gone, also when the command that changes them stops halfway.
-- Purely additive: the previous release does not read it. The name leaves the brand out for the reason given in
-- 20270313000000_pilot_work.
BEGIN;

CREATE TABLE pilot_key_changes (
  one boolean PRIMARY KEY DEFAULT true CHECK (one),
  since timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE pilot_key_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot_key_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY pilot_key_changes_system ON pilot_key_changes
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));
-- A job acts for the Space of its bot, and has to see that they are closed. It says nothing about any Space.
CREATE POLICY pilot_key_changes_tenant ON pilot_key_changes FOR SELECT
  USING (NULLIF(current_setting('app.space_id', true), '') IS NOT NULL);
GRANT SELECT, INSERT, UPDATE, DELETE ON pilot_key_changes TO rakazo_app;

COMMIT;
