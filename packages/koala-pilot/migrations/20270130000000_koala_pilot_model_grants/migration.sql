BEGIN;

CREATE TABLE koala_pilot_models (
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  model_id text NOT NULL CHECK (length(model_id) BETWEEN 1 AND 160),
  PRIMARY KEY (space_id, model_id)
);

CREATE TABLE koala_pilot_people (
  space_id text NOT NULL,
  model_id text NOT NULL,
  user_id text NOT NULL,
  PRIMARY KEY (space_id, model_id, user_id),
  FOREIGN KEY (space_id, model_id) REFERENCES koala_pilot_models ON DELETE CASCADE,
  FOREIGN KEY (space_id, user_id) REFERENCES space_members ("spaceId", "userId") ON DELETE CASCADE
);

CREATE TABLE koala_pilot_agents (
  space_id text NOT NULL,
  model_id text NOT NULL,
  bot_id text NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  PRIMARY KEY (space_id, model_id, bot_id),
  FOREIGN KEY (space_id, model_id) REFERENCES koala_pilot_models ON DELETE CASCADE
);

CREATE FUNCTION koala_pilot_member_role(space text, person text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT m.role
  FROM public.spaces s
  JOIN public.space_members sm ON sm."spaceId" = s.id
  JOIN public.member m ON m."organizationId" = s."organizationId" AND m."userId" = sm."userId"
  JOIN public."user" u ON u.id = sm."userId"
  WHERE s.id = space AND u.id = person
    AND s."deletingAt" IS NULL AND s."pausedAt" IS NULL AND u."deactivatedAt" IS NULL
$$;

CREATE FUNCTION koala_pilot_actor_space() RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT NULLIF(current_setting('app.space_id', true), '')
$$;

CREATE FUNCTION koala_pilot_actor_user() RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')
$$;

CREATE FUNCTION koala_pilot_manages(space text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(space = public.koala_pilot_actor_space()
    AND public.koala_pilot_member_role(space, public.koala_pilot_actor_user()) = 'owner', false)
$$;

CREATE FUNCTION koala_pilot_person_granted(space text, model text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(space = public.koala_pilot_actor_space()
    AND public.koala_pilot_member_role(space, public.koala_pilot_actor_user()) IN ('owner', 'admin', 'member')
    AND EXISTS (
      SELECT 1 FROM public.koala_pilot_people p
      WHERE p.space_id = space AND p.model_id = model AND p.user_id = public.koala_pilot_actor_user()
    ), false)
$$;

CREATE FUNCTION koala_pilot_can_use(model text, agent text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.koala_pilot_agents g
    JOIN public.bots b ON b.id = g.bot_id AND b."spaceId" = g.space_id
    WHERE b.id = agent AND b."archivedAt" IS NULL AND g.model_id = model
      AND public.koala_pilot_person_granted(g.space_id, model)
  )
$$;

CREATE FUNCTION koala_pilot_can_grant_person(space text, person text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(public.koala_pilot_manages(space)
    AND public.koala_pilot_member_role(space, person) IN ('owner', 'admin', 'member'), false)
$$;

ALTER TABLE koala_pilot_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_pilot_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_pilot_agents ENABLE ROW LEVEL SECURITY;

CREATE POLICY koala_pilot_model_read ON koala_pilot_models FOR SELECT
  USING (koala_pilot_manages(space_id) OR koala_pilot_person_granted(space_id, model_id));
CREATE POLICY koala_pilot_model_connect ON koala_pilot_models FOR INSERT
  WITH CHECK (koala_pilot_manages(space_id));
CREATE POLICY koala_pilot_model_disconnect ON koala_pilot_models FOR DELETE
  USING (koala_pilot_manages(space_id));

CREATE POLICY koala_pilot_person_read ON koala_pilot_people FOR SELECT
  USING (koala_pilot_manages(space_id) OR (
    user_id = koala_pilot_actor_user() AND koala_pilot_person_granted(space_id, model_id)
  ));
CREATE POLICY koala_pilot_person_grant ON koala_pilot_people FOR INSERT
  WITH CHECK (koala_pilot_can_grant_person(space_id, user_id));
CREATE POLICY koala_pilot_person_revoke ON koala_pilot_people FOR DELETE
  USING (koala_pilot_manages(space_id));

CREATE POLICY koala_pilot_agent_read ON koala_pilot_agents FOR SELECT
  USING (koala_pilot_manages(space_id));
CREATE POLICY koala_pilot_agent_grant ON koala_pilot_agents FOR INSERT
  WITH CHECK (koala_pilot_manages(space_id) AND EXISTS (
    SELECT 1 FROM bots b WHERE b.id = bot_id AND b."spaceId" = space_id AND b."archivedAt" IS NULL
  ));
CREATE POLICY koala_pilot_agent_revoke ON koala_pilot_agents FOR DELETE
  USING (koala_pilot_manages(space_id));

REVOKE ALL ON FUNCTION koala_pilot_member_role(text,text), koala_pilot_manages(text),
  koala_pilot_person_granted(text,text), koala_pilot_can_grant_person(text,text),
  koala_pilot_can_use(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_pilot_manages(text), koala_pilot_person_granted(text,text),
  koala_pilot_can_grant_person(text,text), koala_pilot_can_use(text,text) TO rakazo_app;
GRANT SELECT, INSERT, DELETE ON koala_pilot_models, koala_pilot_people, koala_pilot_agents TO rakazo_app;

COMMIT;
