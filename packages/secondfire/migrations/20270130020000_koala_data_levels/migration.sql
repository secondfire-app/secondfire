BEGIN;

CREATE TYPE koala_data_level AS ENUM ('pubblico', 'privato', 'riservato');

CREATE TABLE koala_document_levels (
  artifact_id text PRIMARY KEY REFERENCES artifacts(id) ON DELETE CASCADE,
  level koala_data_level NOT NULL
);

ALTER TABLE koala_document_levels ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_document_level_read ON koala_document_levels FOR SELECT
  USING (EXISTS (SELECT 1 FROM artifacts a WHERE a.id = artifact_id));
CREATE POLICY koala_document_level_change ON koala_document_levels FOR ALL
  USING (EXISTS (
    SELECT 1 FROM artifacts a WHERE a.id = artifact_id
      AND (a."userId" = koala_pilot_actor_user() OR koala_pilot_manages(a."spaceId"))
  ));

CREATE TABLE koala_model_level_blocks (
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  level koala_data_level NOT NULL,
  PRIMARY KEY (space_id, level)
);

ALTER TABLE koala_model_level_blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_model_level_read ON koala_model_level_blocks FOR SELECT
  USING (koala_pilot_space_visible(space_id));
CREATE POLICY koala_model_level_change ON koala_model_level_blocks FOR ALL
  USING (koala_pilot_manages(space_id));

COMMIT;
