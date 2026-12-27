-- Two versions run side by side while one takes the place of the other, and a person may go back to the one before.
-- Both then name a yes for good alike, and both can read what the other wrote. The name leaves the brand out for the
-- reason given in 20270313000000_pilot_work.
BEGIN;

-- The previous release lists and takes back a yes by `id`, this one by `grant_id`. Where the owner of the tables is no
-- superuser, forced row security would leave every row as it is.
ALTER TABLE pilot_logins NO FORCE ROW LEVEL SECURITY;
ALTER TABLE pilot_history NO FORCE ROW LEVEL SECURITY;

-- What was kept of a yes goes along with its name. Whoever gives a new yes then takes it away, in both versions.
ALTER TABLE pilot_sign_ins DROP CONSTRAINT pilot_sign_ins_yes_id_fkey,
  ADD CONSTRAINT pilot_sign_ins_yes_id_fkey FOREIGN KEY (yes_id) REFERENCES pilot_logins(id)
    ON DELETE CASCADE ON UPDATE CASCADE;
UPDATE pilot_logins SET id = grant_id WHERE id <> grant_id;

-- A yes that was given again is another one, whichever version writes it: it has a name of its own, and nothing of the
-- one before counts against it.
CREATE FUNCTION pilot_new_yes() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.id := NEW.grant_id;
  NEW.doubted_by := NULL;
  NEW.proof := NULL;
  NEW.trying := NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER pilot_new_yes BEFORE INSERT OR UPDATE OF grant_id ON pilot_logins
FOR EACH ROW EXECUTE FUNCTION pilot_new_yes();

-- The previous release refuses the whole history of a job for one action that it does not know.
UPDATE pilot_history SET action = 'login', result = 'skipped', control = 'yes ended' WHERE action = 'always';

ALTER TABLE pilot_logins FORCE ROW LEVEL SECURITY;
ALTER TABLE pilot_history FORCE ROW LEVEL SECURITY;

COMMIT;
