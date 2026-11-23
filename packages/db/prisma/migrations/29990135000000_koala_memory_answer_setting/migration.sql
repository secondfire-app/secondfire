-- Koala fork, memoria: «Risposta scritta in Chiedi alla memoria» (23/11/2026), experimental.
-- One switch per space, off by default. With it on, «Chiedi alla memoria» also writes a short
-- answer above the places found, after a separate check that the sources speak of exactly the
-- thing asked. Additive: one new table and its policies. No existing row changes; nothing is
-- deleted. A space without a row is off.
--
-- Who sees what: every full person of the company reads the switch (the API reads it as the
-- system when a member asks the memory); only the owner and the company administrators change
-- it, by their own request, and the row keeps who did.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_memory_answer_settings (
  "spaceId" TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION koala_memory_answer_stamp() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  NEW."updatedAt" := clock_timestamp();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS koala_memory_answer_stamp ON koala_memory_answer_settings;
CREATE TRIGGER koala_memory_answer_stamp BEFORE INSERT OR UPDATE ON koala_memory_answer_settings
  FOR EACH ROW EXECUTE FUNCTION koala_memory_answer_stamp();

ALTER TABLE koala_memory_answer_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_memory_answer_system ON koala_memory_answer_settings;
CREATE POLICY koala_memory_answer_system ON koala_memory_answer_settings
  USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_memory_answer_read ON koala_memory_answer_settings;
CREATE POLICY koala_memory_answer_read ON koala_memory_answer_settings FOR SELECT
  USING (koala_practice_insider("spaceId"));
DROP POLICY IF EXISTS koala_memory_answer_insert ON koala_memory_answer_settings;
CREATE POLICY koala_memory_answer_insert ON koala_memory_answer_settings FOR INSERT
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_memory_answer_update ON koala_memory_answer_settings;
CREATE POLICY koala_memory_answer_update ON koala_memory_answer_settings FOR UPDATE
  USING (koala_practice_space_manager("spaceId") AND koala_practice_person_request())
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));

COMMIT;
