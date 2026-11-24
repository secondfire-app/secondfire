-- Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026), experimental.
-- Decision after the live test of 24/11: the switch cannot be turned on by a person who has no
-- model connected. Until now it could, and from that moment the agents stopped writing the memory
-- while the writer wrote nothing. The app refuses first, with words a person understands; this is
-- the same refusal in the database, for any other way in.
--
-- Additive: one function and one trigger on koala_memory_writer_settings. No row changes.
-- The check runs as the person who asks: row security shows them their own connections, and the
-- settings policy already lets them name only themselves as the lender.
BEGIN;

CREATE OR REPLACE FUNCTION koala_memory_writer_needs_model() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.enabled AND NOT EXISTS (
    SELECT 1 FROM user_model_credentials c WHERE c."userId" = NEW."modelUserId"
  ) THEN
    RAISE EXCEPTION 'koala_memory_writer_needs_model' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION koala_memory_writer_needs_model() FROM PUBLIC;

DROP TRIGGER IF EXISTS koala_memory_writer_needs_model ON koala_memory_writer_settings;
CREATE TRIGGER koala_memory_writer_needs_model
  BEFORE INSERT OR UPDATE OF enabled, "modelUserId" ON koala_memory_writer_settings
  FOR EACH ROW EXECUTE FUNCTION koala_memory_writer_needs_model();

COMMIT;
