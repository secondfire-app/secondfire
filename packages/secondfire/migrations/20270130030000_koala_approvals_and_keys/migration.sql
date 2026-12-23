BEGIN;

CREATE TABLE koala_document_deliveries (
  id uuid PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  artifact_id text NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  destination text NOT NULL,
  level koala_data_level NOT NULL CHECK (level <> 'riservato'),
  status text NOT NULL CHECK (status IN ('pending', 'sending', 'sent', 'uncertain')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE koala_delivery_rules (
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('target', 'kind')),
  destination text NOT NULL,
  PRIMARY KEY (space_id, user_id, kind, destination)
);

CREATE TABLE koala_key_settings (
  space_id text PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
  members_can_create boolean NOT NULL
);

CREATE TABLE koala_program_keys (
  id uuid PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  bot_id text NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  digest text NOT NULL UNIQUE,
  access text NOT NULL CHECK (access IN ('read', 'work')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (space_id, user_id) REFERENCES space_members ("spaceId", "userId") ON DELETE CASCADE
);

CREATE FUNCTION koala_pilot_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_pilot_member_role(public.koala_pilot_actor_space(), public.koala_pilot_actor_user())
$$;
REVOKE ALL ON FUNCTION koala_pilot_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_pilot_role() TO rakazo_app;

ALTER TABLE koala_document_deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_document_delivery_owner ON koala_document_deliveries
  USING (koala_pilot_space_visible(space_id) AND koala_pilot_role() <> 'guest'
    AND user_id = koala_pilot_actor_user()
    AND EXISTS (SELECT 1 FROM artifacts a WHERE a.id = artifact_id));

ALTER TABLE koala_delivery_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_delivery_rules_owner ON koala_delivery_rules
  USING (koala_pilot_space_visible(space_id) AND koala_pilot_role() <> 'guest'
    AND user_id = koala_pilot_actor_user());

ALTER TABLE koala_key_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_key_settings_read ON koala_key_settings FOR SELECT
  USING (koala_pilot_space_visible(space_id));
CREATE POLICY koala_key_settings_change ON koala_key_settings FOR ALL
  USING (space_id = koala_pilot_actor_space() AND koala_pilot_role() = 'owner');

ALTER TABLE koala_program_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_program_keys_owner ON koala_program_keys
  USING (koala_pilot_space_visible(space_id) AND koala_pilot_role() <> 'guest'
    AND user_id = koala_pilot_actor_user())
  WITH CHECK (koala_pilot_space_visible(space_id) AND user_id = koala_pilot_actor_user()
    AND (koala_pilot_role() = 'owner' OR (koala_pilot_role() IN ('admin', 'member')
      AND EXISTS (SELECT 1 FROM koala_key_settings WHERE members_can_create AND space_id = koala_pilot_actor_space())))
    AND EXISTS (
      SELECT 1 FROM bots b WHERE b.id = bot_id AND b."spaceId" = koala_pilot_actor_space()
        AND b."archivedAt" IS NULL
    ));

CREATE FUNCTION koala_consult_program_key(key_digest text)
RETURNS TABLE (id uuid, space_id text, user_id text, bot_id text, email text, access text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.id, k.space_id, k.user_id, k.bot_id, u.email, k.access
  FROM public.koala_program_keys k
  JOIN public.bots b ON b.id = k.bot_id AND b."spaceId" = k.space_id
  JOIN public."user" u ON u.id = k.user_id
  WHERE k.digest = key_digest AND (k.expires_at IS NULL OR k.expires_at > statement_timestamp())
    AND b."archivedAt" IS NULL
    AND public.koala_pilot_member_role(k.space_id, k.user_id) IN ('owner', 'admin', 'member')
$$;
REVOKE ALL ON FUNCTION koala_consult_program_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_consult_program_key(text) TO rakazo_app;

CREATE FUNCTION koala_pilot_notice_owners() RETURNS TABLE (user_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT sm."userId" FROM public.space_members sm
  WHERE sm."spaceId" = public.koala_pilot_actor_space()
    AND public.koala_pilot_role() IN ('owner', 'admin', 'member')
    AND public.koala_pilot_member_role(sm."spaceId", sm."userId") = 'owner'
$$;
REVOKE ALL ON FUNCTION koala_pilot_notice_owners() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_pilot_notice_owners() TO rakazo_app;

COMMIT;
