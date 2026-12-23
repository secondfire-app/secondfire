BEGIN;

CREATE FUNCTION koala_manageable_program_keys()
RETURNS TABLE (id uuid, user_id text, bot_id text, access text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.id, k.user_id, k.bot_id, k.access, k.expires_at
  FROM public.koala_program_keys k
  WHERE public.koala_pilot_manages(k.space_id)
  ORDER BY k.created_at DESC, k.id
$$;
REVOKE ALL ON FUNCTION koala_manageable_program_keys() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_manageable_program_keys() TO rakazo_app;

CREATE FUNCTION koala_revoke_program_key(key_id uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH revoked AS (
    DELETE FROM public.koala_program_keys k
    WHERE k.id = key_id AND public.koala_pilot_space_visible(k.space_id)
      AND public.koala_pilot_role() IN ('owner', 'admin', 'member')
      AND (k.user_id = public.koala_pilot_actor_user() OR public.koala_pilot_manages(k.space_id))
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM revoked)
$$;
REVOKE ALL ON FUNCTION koala_revoke_program_key(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_revoke_program_key(uuid) TO rakazo_app;

COMMIT;
