BEGIN;

CREATE TABLE koala_pilot_projects (
  id uuid PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  creator_id text REFERENCES "user"(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  client_name text CHECK (char_length(client_name) BETWEEN 1 AND 160),
  UNIQUE (id, space_id)
);
CREATE TABLE koala_pilot_project_people (
  project_id uuid NOT NULL REFERENCES koala_pilot_projects ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX ON koala_pilot_project_people (user_id, project_id);

CREATE TABLE koala_pilot_teams (
  id uuid PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  leader_id text NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  UNIQUE (id, space_id)
);
CREATE TABLE koala_pilot_team_agents (
  team_id uuid NOT NULL REFERENCES koala_pilot_teams ON DELETE CASCADE,
  bot_id text NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, bot_id)
);
ALTER TABLE koala_pilot_teams ADD FOREIGN KEY (id, leader_id)
  REFERENCES koala_pilot_team_agents (team_id, bot_id) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE koala_pilot_agent_roles (
  bot_id text PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (char_length(role) BETWEEN 1 AND 160)
);
CREATE TABLE koala_pilot_space_rules (
  space_id text PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
  body text NOT NULL
);

CREATE TABLE koala_pilot_chats (
  id uuid PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  creator_id text REFERENCES "user"(id) ON DELETE SET NULL,
  project_id uuid,
  team_id uuid,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  practice boolean NOT NULL DEFAULT false,
  FOREIGN KEY (project_id, space_id) REFERENCES koala_pilot_projects (id, space_id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, space_id) REFERENCES koala_pilot_teams (id, space_id) ON DELETE CASCADE,
  CHECK (NOT practice OR (project_id IS NOT NULL AND team_id IS NULL))
);
CREATE UNIQUE INDEX ON koala_pilot_chats (project_id) WHERE practice;
CREATE INDEX ON koala_pilot_chats (space_id);
CREATE INDEX ON koala_pilot_chats (project_id, space_id);
CREATE INDEX ON koala_pilot_chats (team_id, space_id);

CREATE TABLE koala_pilot_chat_people (
  chat_id uuid NOT NULL REFERENCES koala_pilot_chats ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX ON koala_pilot_chat_people (user_id, chat_id);
CREATE TABLE koala_pilot_chat_invites (
  chat_id uuid NOT NULL REFERENCES koala_pilot_chats ON DELETE CASCADE,
  email text NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  expires_at timestamptz NOT NULL DEFAULT (statement_timestamp() + interval '14 days'),
  accepted_user_id text REFERENCES "user"(id) ON DELETE CASCADE,
  PRIMARY KEY (chat_id, email)
);
CREATE INDEX ON koala_pilot_chat_invites (email, chat_id);
CREATE TABLE koala_pilot_chat_agents (
  chat_id uuid NOT NULL REFERENCES koala_pilot_chats ON DELETE CASCADE,
  bot_id text NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  PRIMARY KEY (chat_id, bot_id)
);
CREATE TABLE koala_pilot_practice_models (
  chat_id uuid PRIMARY KEY REFERENCES koala_pilot_chats ON DELETE CASCADE,
  bot_id text NOT NULL,
  payer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  model_id text NOT NULL,
  FOREIGN KEY (chat_id, bot_id) REFERENCES koala_pilot_chat_agents ON DELETE CASCADE
);

CREATE TABLE koala_pilot_chat_messages (
  id uuid PRIMARY KEY,
  chat_id uuid NOT NULL REFERENCES koala_pilot_chats ON DELETE CASCADE,
  author_id text REFERENCES "user"(id) ON DELETE SET NULL,
  bot_id text REFERENCES bots(id) ON DELETE SET NULL,
  author_name text NOT NULL,
  body text NOT NULL,
  level koala_data_level NOT NULL DEFAULT 'privato',
  citations uuid[] NOT NULL DEFAULT '{}',
  reply_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (chat_id, id),
  FOREIGN KEY (chat_id, reply_id) REFERENCES koala_pilot_chat_messages (chat_id, id)
);
CREATE INDEX ON koala_pilot_chat_messages (chat_id, created_at DESC, id DESC);

CREATE TABLE koala_pilot_chat_answer_requests (
  id uuid PRIMARY KEY,
  chat_id uuid NOT NULL REFERENCES koala_pilot_chats ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE INDEX ON koala_pilot_chat_answer_requests (chat_id, user_id);

CREATE TABLE koala_pilot_sources (
  id uuid PRIMARY KEY,
  project_id uuid REFERENCES koala_pilot_projects ON DELETE CASCADE,
  chat_id uuid REFERENCES koala_pilot_chats ON DELETE CASCADE,
  creator_id text REFERENCES "user"(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  CHECK (num_nonnulls(project_id, chat_id) = 1)
);
CREATE INDEX ON koala_pilot_sources (project_id);
CREATE INDEX ON koala_pilot_sources (chat_id);
CREATE TABLE koala_pilot_source_versions (
  id uuid PRIMARY KEY,
  source_id uuid NOT NULL REFERENCES koala_pilot_sources ON DELETE CASCADE,
  version int NOT NULL CHECK (version > 0),
  level koala_data_level NOT NULL,
  body text NOT NULL,
  UNIQUE (source_id, version)
);

CREATE FUNCTION koala_pilot_insider(space text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(space = public.koala_pilot_actor_space()
    AND public.koala_pilot_member_role(space, public.koala_pilot_actor_user()) IN ('owner','admin','member'), false)
$$;

CREATE FUNCTION koala_pilot_project_manager(project uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.koala_pilot_projects p WHERE p.id = project AND public.koala_pilot_insider(p.space_id)
      AND (public.koala_pilot_manages(p.space_id) OR p.creator_id = public.koala_pilot_actor_user())
  )
$$;

CREATE FUNCTION koala_pilot_project_reader(project uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_pilot_project_manager(project) OR EXISTS (
    SELECT 1 FROM public.koala_pilot_projects p JOIN public.koala_pilot_project_people m ON m.project_id = p.id
    WHERE p.id = project AND public.koala_pilot_space_visible(p.space_id)
      AND m.user_id = public.koala_pilot_actor_user()
  )
$$;

CREATE FUNCTION koala_pilot_chat_manager(chat uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.koala_pilot_chats c WHERE c.id = chat AND public.koala_pilot_insider(c.space_id)
      AND (public.koala_pilot_manages(c.space_id) OR public.koala_pilot_project_manager(c.project_id)
        OR (NOT c.practice AND c.creator_id = public.koala_pilot_actor_user()
          AND (c.project_id IS NULL OR public.koala_pilot_project_reader(c.project_id))))
  )
$$;

CREATE FUNCTION koala_pilot_chat_reader(chat uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_pilot_chat_manager(chat) OR EXISTS (
    SELECT 1 FROM public.koala_pilot_chats c
    JOIN public.spaces s ON s.id = c.space_id AND s."deletingAt" IS NULL AND (to_jsonb(s)->>'pausedAt') IS NULL
    JOIN public."user" u ON u.id = public.koala_pilot_actor_user() AND u."deactivatedAt" IS NULL
    WHERE c.id = chat AND c.space_id = public.koala_pilot_actor_space() AND (
      (c.practice AND public.koala_pilot_insider(c.space_id) AND public.koala_pilot_project_reader(c.project_id))
      OR (NOT c.practice AND public.koala_pilot_insider(c.space_id)
        AND (c.project_id IS NULL OR public.koala_pilot_project_reader(c.project_id))
        AND EXISTS (SELECT 1 FROM public.koala_pilot_chat_people p WHERE p.chat_id = c.id AND p.user_id = u.id))
      OR (c.practice AND EXISTS (
        SELECT 1 FROM public.koala_pilot_chat_invites i WHERE i.chat_id = c.id AND i.accepted_user_id = u.id))
    )
  )
$$;

CREATE FUNCTION koala_pilot_accept_practice_invite(chat uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH accepted AS (
    UPDATE public.koala_pilot_chat_invites i SET accepted_user_id = u.id
    FROM public."user" u, public.koala_pilot_chats c, public.spaces s
    WHERE i.chat_id = chat AND c.id = i.chat_id AND c.practice
      AND s.id = c.space_id AND s.id = public.koala_pilot_actor_space()
      AND s."deletingAt" IS NULL AND (to_jsonb(s)->>'pausedAt') IS NULL
      AND u.id = public.koala_pilot_actor_user() AND u."deactivatedAt" IS NULL
      AND u."emailVerified" AND i.email = lower(u.email)
      AND (i.accepted_user_id = u.id OR (i.accepted_user_id IS NULL AND i.expires_at > statement_timestamp()))
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM accepted)
$$;

CREATE FUNCTION koala_pilot_shareable_person(space text, person text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(public.koala_pilot_insider(space)
    AND public.koala_pilot_member_role(space, person) IN ('owner','admin','member'), false)
$$;

CREATE FUNCTION koala_pilot_agent_in_space(agent text, space text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.bots b WHERE b.id = agent AND b."spaceId" = space AND b."archivedAt" IS NULL
  )
$$;

CREATE FUNCTION koala_pilot_chat_roster(chat uuid)
RETURNS TABLE ("botId" text, name text, role text, leader boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT b.id, b.name, r.role, COALESCE(t.leader_id = b.id, false)
  FROM public.koala_pilot_chats c
  LEFT JOIN public.koala_pilot_teams t ON t.id = c.team_id
  JOIN public.bots b ON b."spaceId" = c.space_id AND b."archivedAt" IS NULL AND (
    EXISTS (SELECT 1 FROM public.koala_pilot_chat_agents a WHERE a.chat_id = c.id AND a.bot_id = b.id)
    OR EXISTS (SELECT 1 FROM public.koala_pilot_team_agents a WHERE a.team_id = t.id AND a.bot_id = b.id)
  )
  LEFT JOIN public.koala_pilot_agent_roles r ON r.bot_id = b.id AND r.space_id = c.space_id
  WHERE c.id = chat AND public.koala_pilot_chat_reader(c.id)
  ORDER BY 4 DESC, b.name, b.id
$$;

ALTER TABLE koala_pilot_projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_projects_read ON koala_pilot_projects FOR SELECT USING (koala_pilot_project_reader(id));
CREATE POLICY koala_projects_create ON koala_pilot_projects FOR INSERT
  WITH CHECK (koala_pilot_insider(space_id) AND creator_id = koala_pilot_actor_user());

ALTER TABLE koala_pilot_project_people ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_project_people_manage ON koala_pilot_project_people
  USING (koala_pilot_project_manager(project_id))
  WITH CHECK (koala_pilot_project_manager(project_id)
    AND koala_pilot_shareable_person(koala_pilot_actor_space(), user_id));

ALTER TABLE koala_pilot_teams ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_teams_read ON koala_pilot_teams FOR SELECT USING (koala_pilot_insider(space_id));
CREATE POLICY koala_teams_create ON koala_pilot_teams FOR INSERT
  WITH CHECK (koala_pilot_manages(space_id) AND koala_pilot_agent_in_space(leader_id, space_id));
ALTER TABLE koala_pilot_team_agents ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_team_agents_read ON koala_pilot_team_agents FOR SELECT
  USING (EXISTS (SELECT 1 FROM koala_pilot_teams WHERE id = team_id));
CREATE POLICY koala_team_agents_add ON koala_pilot_team_agents FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM koala_pilot_teams WHERE id = team_id
    AND koala_pilot_manages(space_id) AND koala_pilot_agent_in_space(bot_id, space_id)));

ALTER TABLE koala_pilot_agent_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_agent_roles_read ON koala_pilot_agent_roles FOR SELECT USING (koala_pilot_insider(space_id));
CREATE POLICY koala_agent_roles_write ON koala_pilot_agent_roles
  USING (koala_pilot_manages(space_id))
  WITH CHECK (koala_pilot_manages(space_id) AND koala_pilot_agent_in_space(bot_id, space_id));

ALTER TABLE koala_pilot_space_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_space_rules_read ON koala_pilot_space_rules FOR SELECT USING (koala_pilot_insider(space_id));
CREATE POLICY koala_space_rules_write ON koala_pilot_space_rules USING (koala_pilot_manages(space_id));

ALTER TABLE koala_pilot_chats ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_chats_read ON koala_pilot_chats FOR SELECT USING (koala_pilot_chat_reader(id));
CREATE POLICY koala_chats_create ON koala_pilot_chats FOR INSERT
  WITH CHECK (koala_pilot_insider(space_id) AND creator_id = koala_pilot_actor_user() AND (
    (practice AND koala_pilot_project_manager(project_id))
    OR (NOT practice AND (project_id IS NULL OR koala_pilot_project_reader(project_id)))
  ));

ALTER TABLE koala_pilot_chat_people ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_chat_people_manage ON koala_pilot_chat_people
  USING (koala_pilot_chat_manager(chat_id))
  WITH CHECK (koala_pilot_chat_manager(chat_id)
    AND koala_pilot_shareable_person(koala_pilot_actor_space(), user_id));

ALTER TABLE koala_pilot_chat_invites ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_chat_invites_manage ON koala_pilot_chat_invites
  USING (koala_pilot_chat_manager(chat_id) AND EXISTS (
    SELECT 1 FROM koala_pilot_chats WHERE id = chat_id AND practice))
  WITH CHECK (accepted_user_id IS NULL AND koala_pilot_chat_manager(chat_id) AND EXISTS (
    SELECT 1 FROM koala_pilot_chats WHERE id = chat_id AND practice));

ALTER TABLE koala_pilot_chat_agents ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_chat_agents_read ON koala_pilot_chat_agents FOR SELECT
  USING (koala_pilot_chat_reader(chat_id));
CREATE POLICY koala_chat_agents_add ON koala_pilot_chat_agents FOR INSERT
  WITH CHECK (koala_pilot_chat_manager(chat_id) AND EXISTS (
    SELECT 1 FROM koala_pilot_chats WHERE id = chat_id AND koala_pilot_agent_in_space(bot_id, space_id)));

ALTER TABLE koala_pilot_practice_models ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_practice_models_read ON koala_pilot_practice_models FOR SELECT
  USING (koala_pilot_chat_reader(chat_id));
CREATE POLICY koala_practice_models_write ON koala_pilot_practice_models
  USING (EXISTS (SELECT 1 FROM koala_pilot_chats WHERE id = chat_id AND practice AND koala_pilot_manages(space_id)))
  WITH CHECK (payer_id = koala_pilot_actor_user() AND koala_pilot_can_use(model_id, bot_id)
    AND EXISTS (SELECT 1 FROM koala_pilot_chats WHERE id = chat_id AND practice AND koala_pilot_manages(space_id)));

ALTER TABLE koala_pilot_chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_chat_messages_read ON koala_pilot_chat_messages FOR SELECT
  USING (koala_pilot_chat_reader(chat_id));
CREATE POLICY koala_chat_messages_write ON koala_pilot_chat_messages FOR INSERT
  WITH CHECK (koala_pilot_chat_reader(chat_id) AND author_id = koala_pilot_actor_user() AND bot_id IS NULL
    AND level = 'privato' AND cardinality(citations) = 0);

CREATE POLICY koala_chat_answer_write ON koala_pilot_chat_messages FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()) AND bot_id IS NOT NULL AND author_id IS NULL);

ALTER TABLE koala_pilot_chat_answer_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_answer_requests_read ON koala_pilot_chat_answer_requests FOR SELECT
  USING (user_id = koala_pilot_actor_user() AND koala_pilot_chat_reader(chat_id));
CREATE POLICY koala_answer_requests_create ON koala_pilot_chat_answer_requests FOR INSERT
  WITH CHECK (user_id = koala_pilot_actor_user() AND koala_pilot_chat_reader(chat_id));

ALTER TABLE koala_pilot_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_sources_read ON koala_pilot_sources FOR SELECT
  USING (koala_pilot_project_reader(project_id) OR koala_pilot_chat_reader(chat_id));
CREATE POLICY koala_sources_add ON koala_pilot_sources FOR INSERT
  WITH CHECK (creator_id = koala_pilot_actor_user() AND
    (koala_pilot_project_reader(project_id) OR koala_pilot_chat_reader(chat_id)));

ALTER TABLE koala_pilot_source_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_versions_read ON koala_pilot_source_versions FOR SELECT
  USING (EXISTS (SELECT 1 FROM koala_pilot_sources s WHERE s.id = source_id));
CREATE POLICY koala_versions_add ON koala_pilot_source_versions FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM koala_pilot_sources s WHERE s.id = source_id AND
    s.creator_id = koala_pilot_actor_user() AND (level <> 'riservato' OR NOT EXISTS (
      SELECT 1 FROM koala_pilot_chats c WHERE c.id = s.chat_id AND c.practice))));

REVOKE ALL ON FUNCTION koala_pilot_insider(text), koala_pilot_project_manager(uuid),
  koala_pilot_project_reader(uuid), koala_pilot_chat_reader(uuid), koala_pilot_chat_manager(uuid),
  koala_pilot_shareable_person(text,text), koala_pilot_agent_in_space(text,text),
  koala_pilot_chat_roster(uuid), koala_pilot_accept_practice_invite(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_pilot_insider(text), koala_pilot_project_manager(uuid),
  koala_pilot_project_reader(uuid), koala_pilot_chat_reader(uuid), koala_pilot_chat_manager(uuid),
  koala_pilot_shareable_person(text,text), koala_pilot_agent_in_space(text,text),
  koala_pilot_chat_roster(uuid), koala_pilot_accept_practice_invite(uuid) TO rakazo_app;

COMMIT;
