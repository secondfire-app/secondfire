-- deferred
-- Pilot no longer says that a login surely got in: it was sent, refused, or nobody knows. What said so goes away once no
-- server writes it any more. The name leaves the brand out for the reason given in 20270313000000_pilot_work.
CREATE OR REPLACE FUNCTION pilot_new_yes() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.id := NEW.grant_id;
  NEW.doubted_by := NULL;
  NEW.trying := NULL;
  RETURN NEW;
END $$;
ALTER TABLE pilot_logins DROP COLUMN proof;
