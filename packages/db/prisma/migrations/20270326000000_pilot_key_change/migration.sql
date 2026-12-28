-- The commands that began to change the keys of the installation and did not finish. Pilot starts no job while there is
-- one, also when the command died. There is always this one row: whoever cannot read it takes the keys for changing.
-- Purely additive: the previous release does not read it. The name leaves the brand out for the reason given in
-- 20270313000000_pilot_work.
BEGIN;

CREATE TABLE pilot_key_change (
  one boolean PRIMARY KEY DEFAULT true CHECK (one),
  unfinished text[] NOT NULL DEFAULT '{}'
);
INSERT INTO pilot_key_change DEFAULT VALUES;

ALTER TABLE pilot_key_change ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot_key_change FORCE ROW LEVEL SECURITY;
CREATE POLICY pilot_key_change_tenant ON pilot_key_change FOR SELECT
  USING (NULLIF(current_setting('app.user_id', true), '') IS NOT NULL);
CREATE POLICY pilot_key_change_system ON pilot_key_change
  USING ((SELECT app_rls_bypass()))
  WITH CHECK ((SELECT app_rls_bypass()));
GRANT SELECT, UPDATE ON pilot_key_change TO rakazo_app;

COMMIT;
