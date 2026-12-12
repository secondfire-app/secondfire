CREATE FUNCTION koala_lock_arkbrain_member_writes(org text, space text, person text)
RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT pg_advisory_xact_lock(hashtextextended(
    '["arkbrain-member-write",' || to_json(org)::text || ',' ||
    to_json(space)::text || ',' || to_json(person)::text || ']', 0))
$$;

REVOKE ALL ON FUNCTION koala_lock_arkbrain_member_writes(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_lock_arkbrain_member_writes(text, text, text) TO rakazo_app;

CREATE FUNCTION koala_lock_arkbrain_membership_addition() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.koala_lock_arkbrain_member_writes(NEW."organizationId", NEW."spaceId", NEW."userId");
  RETURN NEW;
END;
$$;

CREATE TRIGGER koala_arkbrain_membership_addition
BEFORE INSERT OR UPDATE OF "organizationId", "spaceId", "userId" ON space_members
FOR EACH ROW EXECUTE FUNCTION koala_lock_arkbrain_membership_addition();
