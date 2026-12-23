BEGIN;

CREATE TABLE koala_bot_computer_defaults (
  organization_id text UNIQUE REFERENCES organization(id) ON DELETE CASCADE,
  space_id text UNIQUE REFERENCES spaces(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('team', 'dedicated')),
  CHECK (num_nonnulls(organization_id, space_id) = 1)
);

ALTER TABLE koala_bot_computer_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_bot_computer_defaults FORCE ROW LEVEL SECURITY;

CREATE POLICY koala_bot_computer_defaults_read ON koala_bot_computer_defaults FOR SELECT TO rakazo_app
  USING (
    (space_id IS NOT NULL AND koala_pilot_space_visible(space_id))
    OR EXISTS (
      SELECT 1 FROM spaces s
      WHERE s.id = koala_pilot_actor_space()
        AND s."organizationId" = organization_id AND koala_pilot_space_visible(s.id)
    )
  );

CREATE POLICY koala_bot_computer_defaults_system ON koala_bot_computer_defaults FOR ALL TO rakazo_app
  USING (app_rls_bypass())
  WITH CHECK (app_rls_bypass());

GRANT SELECT, INSERT, UPDATE, DELETE ON koala_bot_computer_defaults TO rakazo_app;

COMMIT;
