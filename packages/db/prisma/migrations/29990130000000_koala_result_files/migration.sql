-- Koala fork, file dei risultati in chat (22/11/2026), approved by the owner: at the end of a turn
-- Koala attaches the new result files of that turn by itself. «Allega da solo i file dei
-- risultati» is one switch per space, on by default: a space without a row is on.
-- Additive: one new table and its policies. No existing row changes; nothing is deleted.
-- Reversible: dropping the table turns the switch back on everywhere.
--
-- Who sees what: whoever is in the space reads the switch; only the owner and the company
-- administrators, in the space they act in, change it (the functions of the company's koala).
BEGIN;

CREATE TABLE IF NOT EXISTS koala_result_file_settings (
  "spaceId" TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "autoAttach" BOOLEAN NOT NULL DEFAULT true,
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE koala_result_file_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_result_files_system ON koala_result_file_settings;
CREATE POLICY koala_result_files_system ON koala_result_file_settings
  USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_result_files_read ON koala_result_file_settings;
CREATE POLICY koala_result_files_read ON koala_result_file_settings FOR SELECT
  USING (koala_space_look_readable("spaceId"));
DROP POLICY IF EXISTS koala_result_files_insert ON koala_result_file_settings;
CREATE POLICY koala_result_files_insert ON koala_result_file_settings FOR INSERT WITH CHECK (
  koala_space_look_writable("spaceId")
  AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_result_files_update ON koala_result_file_settings;
CREATE POLICY koala_result_files_update ON koala_result_file_settings FOR UPDATE
  USING (koala_space_look_writable("spaceId"))
  WITH CHECK (koala_space_look_writable("spaceId")
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));

GRANT SELECT, INSERT, UPDATE ON koala_result_file_settings TO rakazo_app;
COMMIT;
