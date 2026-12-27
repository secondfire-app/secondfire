-- What ends a kept sign-in ends it at once, in its own transaction: taking back the yes it came from, or any change
-- to the login. And of two jobs the later one has it. Purely additive: the previous release writes none of this, and
-- what it left is not read any more. The name leaves the brand out for the reason given in 20270313000000_pilot_work.
BEGIN;

DELETE FROM pilot_sign_ins;
ALTER TABLE pilot_sign_ins
  -- The yes for good it came from. Taking that back removes this.
  ADD COLUMN yes_id text REFERENCES pilot_logins(id) ON DELETE CASCADE,
  -- When the job that has it was asked for.
  ADD COLUMN job_at timestamptz NOT NULL DEFAULT '-infinity';
CREATE INDEX pilot_sign_ins_yes ON pilot_sign_ins (yes_id);

-- A login may be chosen for bots of several Spaces, and whoever changes it works in one of them. Both tables hold
-- their owner to the Space at work too, so each Space is entered in turn, and left at the end. The settings of the
-- function cannot say so: only a superuser may put these two there, and the owner of a database often is none.
CREATE FUNCTION pilot_end_sign_ins() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  one record;
  space text := COALESCE(current_setting('app.space_id', true), '');
  person text := COALESCE(current_setting('app.user_id', true), '');
BEGIN
  PERFORM set_config('app.user_id', NEW."userId", true);
  FOR one IN SELECT b.id, b."spaceId" FROM public.vault_credential_bots b WHERE b."credentialId" = NEW.id
  LOOP
    PERFORM set_config('app.space_id', one."spaceId", true);
    DELETE FROM public.pilot_sign_ins WHERE link_id = one.id;
  END LOOP;
  PERFORM set_config('app.space_id', space, true);
  PERFORM set_config('app.user_id', person, true);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION pilot_end_sign_ins() FROM PUBLIC;

CREATE TRIGGER pilot_end_sign_ins AFTER UPDATE ON vault_credentials
FOR EACH ROW WHEN (OLD."updatedAt" IS DISTINCT FROM NEW."updatedAt")
EXECUTE FUNCTION pilot_end_sign_ins();

COMMIT;
