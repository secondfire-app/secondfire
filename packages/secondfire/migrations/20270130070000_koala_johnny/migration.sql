BEGIN;

-- Native chats use the space access of the original. Pilot rooms have their own reader policy.
CREATE FUNCTION koala_johnny_native_chat(chat text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM threads t
    LEFT JOIN bots b ON b.id = t."botId"
    LEFT JOIN chat_groups g ON g.id = t."groupId"
    WHERE t.id = chat AND koala_pilot_space_visible(t."spaceId")
      AND t."externalConversationId" IS NULL
      AND ((b.id IS NOT NULL AND b."archivedAt" IS NULL)
        OR (g.id IS NOT NULL AND g."archivedAt" IS NULL))
  )
$$;

CREATE FUNCTION koala_johnny_chat_reader(kind text, chat text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN kind = 'room' THEN koala_pilot_chat_reader(chat::uuid)
    ELSE koala_johnny_native_chat(chat) END
$$;

CREATE TABLE koala_johnny_settings (
  space_id text PRIMARY KEY REFERENCES spaces ON DELETE CASCADE,
  review_enabled boolean NOT NULL DEFAULT false,
  check_id uuid,
  check_source text CHECK (check_source IN ('button','mention')),
  requested_at timestamptz,
  check_state text CHECK (check_state IN ('running','done','failed'))
);

CREATE TABLE koala_johnny_connections (
  id uuid PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user" ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON koala_johnny_connections (space_id, expires_at);

CREATE TABLE koala_johnny_followed (
  space_id text NOT NULL REFERENCES spaces ON DELETE CASCADE,
  room_id uuid REFERENCES koala_pilot_chats ON DELETE CASCADE,
  thread_id text REFERENCES threads ON DELETE CASCADE,
  table_room boolean NOT NULL DEFAULT false,
  reader_id text REFERENCES "user" ON DELETE CASCADE,
  enabled_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  CHECK (num_nonnulls(room_id, thread_id) = 1),
  CHECK (NOT table_room OR room_id IS NOT NULL),
  CHECK (room_id IS NULL OR table_room OR reader_id IS NOT NULL),
  UNIQUE (room_id),
  UNIQUE (thread_id)
);
CREATE INDEX ON koala_johnny_followed (space_id);

CREATE TABLE koala_johnny_acknowledgements (
  room_id uuid NOT NULL REFERENCES koala_pilot_chats ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user" ON DELETE CASCADE,
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE koala_johnny_cases (
  id uuid PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces ON DELETE CASCADE,
  room_id uuid REFERENCES koala_pilot_chats ON DELETE CASCADE,
  thread_id text REFERENCES threads ON DELETE CASCADE,
  requester_id text NOT NULL REFERENCES "user" ON DELETE CASCADE,
  requester_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('mention','follow','agent','handoff')),
  source_key text NOT NULL,
  body text NOT NULL,
  caller_bot_id text REFERENCES bots ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  delivered_at timestamptz,
  note text,
  note_at timestamptz,
  closed_at timestamptz,
  answer_id text,
  teaching text,
  approved_at timestamptz,
  needs_approval boolean NOT NULL DEFAULT false,
  CHECK (num_nonnulls(room_id, thread_id) = 1),
  CHECK (kind <> 'agent' OR caller_bot_id IS NOT NULL),
  UNIQUE (space_id, requester_id, source_key)
);
CREATE INDEX ON koala_johnny_cases (space_id, created_at, id) WHERE closed_at IS NULL;
CREATE INDEX ON koala_johnny_cases (room_id, created_at DESC, id);
CREATE INDEX ON koala_johnny_cases (thread_id, created_at DESC, id);

CREATE TABLE koala_johnny_review_receipts (
  space_id text NOT NULL REFERENCES spaces ON DELETE CASCADE,
  signal_id text NOT NULL,
  PRIMARY KEY (space_id, signal_id)
);

ALTER TABLE koala_johnny_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_johnny_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_johnny_followed ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_johnny_acknowledgements ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_johnny_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_johnny_review_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY johnny_settings_read ON koala_johnny_settings FOR SELECT USING (koala_pilot_insider(space_id));
CREATE POLICY johnny_settings_write ON koala_johnny_settings FOR ALL USING (koala_pilot_manages(space_id));
CREATE POLICY johnny_connections_read ON koala_johnny_connections FOR SELECT USING (koala_pilot_insider(space_id));
CREATE POLICY johnny_connections_write ON koala_johnny_connections FOR ALL
  USING (koala_pilot_manages(space_id) AND user_id = koala_pilot_actor_user());
CREATE POLICY johnny_follow_read ON koala_johnny_followed FOR SELECT
  USING (koala_pilot_insider(space_id) AND koala_johnny_chat_reader(
    CASE WHEN room_id IS NOT NULL THEN 'room' ELSE 'native' END, COALESCE(room_id::text, thread_id)));
CREATE FUNCTION koala_johnny_room_shared(chat uuid, reader text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_pilot_chat_reader(chat) AND EXISTS (
    SELECT 1 FROM public.koala_pilot_chat_people p
    JOIN public.koala_pilot_chats c ON c.id = p.chat_id
    WHERE c.id = chat AND p.user_id = reader AND public.koala_pilot_shareable_person(c.space_id, reader)
  )
$$;
REVOKE ALL ON FUNCTION koala_johnny_room_shared(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_johnny_room_shared(uuid, text) TO rakazo_app;
CREATE POLICY johnny_follow_live_reader ON koala_johnny_followed AS RESTRICTIVE FOR SELECT
  USING (reader_id IS NULL OR koala_johnny_room_shared(room_id, reader_id));
CREATE POLICY johnny_follow_write ON koala_johnny_followed FOR ALL
  USING (koala_pilot_insider(space_id) AND (
    (room_id IS NOT NULL AND koala_pilot_chat_manager(room_id)
      AND EXISTS (SELECT 1 FROM koala_pilot_chats c WHERE c.id = room_id
        AND c.space_id = koala_johnny_followed.space_id AND NOT c.practice AND c.project_id IS NULL))
    OR (koala_johnny_native_chat(thread_id) AND EXISTS (
      SELECT 1 FROM threads t JOIN chat_groups g ON g.id = t."groupId"
      WHERE t.id = thread_id AND t."spaceId" = space_id AND
        (g."userId" = koala_pilot_actor_user() OR koala_pilot_manages(t."spaceId"))
    ))
  ));
CREATE POLICY johnny_ack_own ON koala_johnny_acknowledgements FOR ALL
  USING (user_id = koala_pilot_actor_user() AND EXISTS (
    SELECT 1 FROM koala_johnny_followed f WHERE f.room_id = koala_johnny_acknowledgements.room_id AND f.table_room));

CREATE FUNCTION koala_johnny_clear_follow_on_unshare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.koala_johnny_followed WHERE room_id = OLD.chat_id AND reader_id = OLD.user_id;
  RETURN OLD;
END
$$;
REVOKE ALL ON FUNCTION koala_johnny_clear_follow_on_unshare() FROM PUBLIC;
CREATE TRIGGER koala_johnny_unshare AFTER DELETE ON koala_pilot_chat_people
FOR EACH ROW EXECUTE FUNCTION koala_johnny_clear_follow_on_unshare();
CREATE POLICY johnny_case_read ON koala_johnny_cases FOR SELECT
  USING (space_id = koala_pilot_actor_space() AND (
    (requester_id = koala_pilot_actor_user() OR EXISTS (
      SELECT 1 FROM bots b WHERE b.id = caller_bot_id AND b."userId" = koala_pilot_actor_user()
    )) AND koala_johnny_chat_reader(
      CASE WHEN room_id IS NOT NULL THEN 'room' ELSE 'native' END, COALESCE(room_id::text, thread_id))
    OR koala_pilot_manages(space_id)
  ));
CREATE POLICY johnny_case_open ON koala_johnny_cases FOR INSERT
  WITH CHECK (space_id = koala_pilot_actor_space() AND requester_id = koala_pilot_actor_user()
    AND (thread_id IS NOT NULL AND koala_johnny_native_chat(thread_id) OR EXISTS (
      SELECT 1 FROM koala_pilot_chats c WHERE c.id = room_id
        AND c.space_id = koala_johnny_cases.space_id AND (NOT c.practice OR kind = 'mention')))
    AND delivered_at IS NULL AND closed_at IS NULL AND answer_id IS NULL AND approved_at IS NULL AND teaching IS NULL);
CREATE POLICY johnny_case_bridge ON koala_johnny_cases FOR UPDATE USING (koala_pilot_manages(space_id));
CREATE FUNCTION koala_johnny_approve_lesson(case_id uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH approved AS (
    UPDATE public.koala_johnny_cases SET approved_at = COALESCE(approved_at, statement_timestamp())
    WHERE id = case_id AND teaching IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.bots b WHERE b.id = caller_bot_id AND b."spaceId" = space_id
        AND b."userId" = public.koala_pilot_actor_user() AND b."archivedAt" IS NULL
    )
      AND public.koala_pilot_insider(space_id) AND public.koala_johnny_chat_reader(
        CASE WHEN room_id IS NOT NULL THEN 'room' ELSE 'native' END, COALESCE(room_id::text, thread_id))
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM approved)
$$;
REVOKE ALL ON FUNCTION koala_johnny_approve_lesson(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_johnny_approve_lesson(uuid) TO rakazo_app;

CREATE FUNCTION koala_johnny_latest_status(kind text, chat text)
RETURNS TABLE ("createdAt" timestamptz, "deliveredAt" timestamptz, note text, "noteAt" timestamptz,
  "closedAt" timestamptz, "bridgeUntil" timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.created_at, c.delivered_at, c.note, c.note_at, c.closed_at,
    (SELECT max(p.expires_at) FROM public.koala_johnny_connections p WHERE p.space_id = c.space_id)
  FROM public.koala_johnny_cases c
  WHERE c.space_id = public.koala_pilot_actor_space()
    AND public.koala_johnny_chat_reader(kind, chat)
    AND CASE WHEN kind = 'room' THEN c.room_id::text ELSE c.thread_id END = chat
  ORDER BY c.created_at DESC, c.id DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION koala_johnny_latest_status(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_johnny_latest_status(text, text) TO rakazo_app;
CREATE POLICY johnny_review_receipts_manager ON koala_johnny_review_receipts FOR ALL
  USING (koala_pilot_manages(space_id));

ALTER TABLE koala_pilot_chat_answer_requests ADD COLUMN johnny_failed_at timestamptz;
CREATE POLICY johnny_room_failures_read ON koala_pilot_chat_answer_requests FOR SELECT
  USING (EXISTS (SELECT 1 FROM koala_johnny_followed f
    WHERE f.room_id = chat_id AND koala_pilot_manages(f.space_id)));
CREATE POLICY johnny_room_failures_update ON koala_pilot_chat_answer_requests FOR UPDATE
  USING (user_id = koala_pilot_actor_user() AND koala_pilot_chat_reader(chat_id));

CREATE VIEW koala_johnny_review_failures WITH (security_invoker = true) AS
  SELECT r.id, r."threadId" AS chat_id, g.name, r."updatedAt" AS at, f.space_id
  FROM runs r JOIN koala_johnny_followed f ON f.thread_id = r."threadId" AND f.space_id = r."spaceId"
  JOIN threads t ON t.id = r."threadId" JOIN chat_groups g ON g.id = t."groupId"
  WHERE r.status = 'failed' AND r."createdAt" >= f.enabled_at
  UNION ALL
  SELECT a.id::text, c.id::text, c.name, a.johnny_failed_at, f.space_id
  FROM koala_pilot_chat_answer_requests a JOIN koala_johnny_followed f ON f.room_id = a.chat_id
  JOIN koala_pilot_chats c ON c.id = a.chat_id
  WHERE a.johnny_failed_at IS NOT NULL AND a.johnny_failed_at >= f.enabled_at;
GRANT SELECT ON koala_johnny_review_failures TO rakazo_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON koala_johnny_settings, koala_johnny_connections,
  koala_johnny_followed, koala_johnny_acknowledgements, koala_johnny_cases,
  koala_johnny_review_receipts TO rakazo_app;

COMMIT;
