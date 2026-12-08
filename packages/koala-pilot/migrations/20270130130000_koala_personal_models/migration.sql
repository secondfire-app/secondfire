BEGIN;

CREATE TABLE koala_personal_models_disabled (
  organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE
);

ALTER TABLE koala_personal_models_disabled ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_personal_models_read ON koala_personal_models_disabled FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM spaces s WHERE s.id = koala_pilot_actor_space()
      AND s."organizationId" = organization_id AND koala_pilot_space_visible(s.id)
  ));
CREATE POLICY koala_personal_models_change ON koala_personal_models_disabled FOR ALL
  USING (EXISTS (
    SELECT 1 FROM spaces s JOIN member m ON m."organizationId" = s."organizationId"
    WHERE s.id = koala_pilot_actor_space() AND s."organizationId" = organization_id
      AND m."userId" = koala_pilot_actor_user() AND koala_pilot_space_visible(s.id)
      AND m.role ~ '(^|,)[[:space:]]*owner[[:space:]]*(,|$)'
  ));

COMMIT;
