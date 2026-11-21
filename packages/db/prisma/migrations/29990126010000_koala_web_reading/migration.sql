-- Koala fork, «Consenti sempre la lettura dei siti web» (21/11/2026): one switch per space that
-- lets agents read any site with web_fetch without asking. Additive: one new table and its
-- policies. No existing row changes; nothing is deleted. A space without a row is off.
--
-- Who sees what: every full person of the company reads the switch (their agents' runs read it
-- as them); only the owner and the company administrators change it, by their own request. The
-- row is never deleted except by the service, or with its space.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_web_reading_settings (
  "spaceId" TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "readAllSites" BOOLEAN NOT NULL DEFAULT false,
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE koala_web_reading_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_web_reading_system ON koala_web_reading_settings;
CREATE POLICY koala_web_reading_system ON koala_web_reading_settings
  USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_web_reading_read ON koala_web_reading_settings;
CREATE POLICY koala_web_reading_read ON koala_web_reading_settings FOR SELECT
  USING (koala_practice_insider("spaceId"));
DROP POLICY IF EXISTS koala_web_reading_insert ON koala_web_reading_settings;
CREATE POLICY koala_web_reading_insert ON koala_web_reading_settings FOR INSERT
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_web_reading_update ON koala_web_reading_settings;
CREATE POLICY koala_web_reading_update ON koala_web_reading_settings FOR UPDATE
  USING (koala_practice_space_manager("spaceId") AND koala_practice_person_request())
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));

COMMIT;
