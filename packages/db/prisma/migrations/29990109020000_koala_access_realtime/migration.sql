-- Koala fork: notify the existing distributed fanout after an access change commits.
BEGIN;
CREATE OR REPLACE FUNCTION koala_access_changed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE target_space TEXT := COALESCE(NEW."spaceId", OLD."spaceId");
BEGIN
  PERFORM pg_notify('koala_access_changed', target_space);
  PERFORM pg_notify('rakazo_events', json_build_object('topic','koala-access:'||target_space,'payload','')::text);
  PERFORM pg_notify('rakazo_events', json_build_object('topic','roster-space:'||target_space,'payload','')::text);
  RETURN COALESCE(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS koala_access_changed ON space_members;
CREATE TRIGGER koala_access_changed AFTER INSERT OR UPDATE OR DELETE ON space_members
  FOR EACH ROW EXECUTE FUNCTION koala_access_changed();
COMMIT;
