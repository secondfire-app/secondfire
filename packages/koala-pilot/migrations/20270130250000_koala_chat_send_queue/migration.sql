BEGIN;

-- Messages a person wrote while the bot was working, waiting to be sent one turn at a time.
-- One queue per chat thread and sender. The server sends the cards; see docs/koala/chat-send-queue.md.
CREATE TABLE koala_chat_send_queue (
  id uuid PRIMARY KEY,
  space_id text NOT NULL REFERENCES spaces ON DELETE CASCADE,
  thread_id text NOT NULL REFERENCES threads ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user" ON DELETE CASCADE,
  bot_id text REFERENCES bots ON DELETE CASCADE,
  group_id text REFERENCES chat_groups ON DELETE CASCADE,
  client_nonce text NOT NULL CHECK (char_length(client_nonce) BETWEEN 1 AND 200),
  position integer NOT NULL,
  -- Words and mention chips as JSON, sealed with the space's content key like chat messages.
  body text NOT NULL,
  artifact_ids text[] NOT NULL DEFAULT '{}',
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'sending', 'held')),
  sending_since timestamptz,
  -- The token of the send that claimed the card: only that send may remove or settle it.
  claim uuid,
  hold_reason text CHECK (hold_reason IN ('picture', 'refused')),
  hold_message text CHECK (char_length(hold_message) <= 500),
  -- The refusal's stable code, so each client words it in the person's language.
  hold_code text CHECK (char_length(hold_code) <= 100),
  edit_lease text CHECK (char_length(edit_lease) BETWEEN 1 AND 100),
  edit_lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  CHECK (num_nonnulls(bot_id, group_id) = 1),
  CHECK ((state = 'held') = (hold_reason IS NOT NULL)),
  CHECK ((state = 'sending') = (sending_since IS NOT NULL)),
  CHECK ((state = 'sending') = (claim IS NOT NULL)),
  CHECK ((edit_lease IS NULL) = (edit_lease_until IS NULL)),
  UNIQUE (thread_id, user_id, client_nonce)
);
CREATE INDEX ON koala_chat_send_queue (thread_id, user_id, position);
CREATE INDEX ON koala_chat_send_queue (user_id);
CREATE INDEX ON koala_chat_send_queue (space_id);
CREATE INDEX ON koala_chat_send_queue (bot_id) WHERE bot_id IS NOT NULL;
CREATE INDEX ON koala_chat_send_queue (group_id) WHERE group_id IS NOT NULL;

-- The last Resume, or direct send, of a queue: a stopped or failed turn before it pauses nothing.
CREATE TABLE koala_chat_send_queue_marks (
  thread_id text NOT NULL REFERENCES threads ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user" ON DELETE CASCADE,
  space_id text NOT NULL REFERENCES spaces ON DELETE CASCADE,
  resumed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (thread_id, user_id)
);
CREATE INDEX ON koala_chat_send_queue_marks (user_id);
CREATE INDEX ON koala_chat_send_queue_marks (space_id);

-- A person's own queue, in the Space the session acts in, for a chat thread that person can read.
CREATE FUNCTION koala_chat_send_queue_owned(space text, person text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(person = koala_pilot_actor_user() AND space = koala_pilot_actor_space()
    AND koala_pilot_space_visible(space), false)
$$;
REVOKE ALL ON FUNCTION koala_chat_send_queue_owned(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chat_send_queue_owned(text, text) TO rakazo_app;

ALTER TABLE koala_chat_send_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_chat_send_queue FORCE ROW LEVEL SECURITY;
CREATE POLICY koala_chat_send_queue_own ON koala_chat_send_queue
  USING (koala_chat_send_queue_owned(space_id, user_id))
  WITH CHECK (koala_chat_send_queue_owned(space_id, user_id) AND EXISTS (
    SELECT 1 FROM threads t
    WHERE t.id = thread_id AND t."spaceId" = space_id
      AND (t."botId" = bot_id OR t."memberBotId" = bot_id OR t."groupId" = group_id)
  ));
-- System work, such as clearing a chat for everyone, reaches every person's cards.
CREATE POLICY koala_chat_send_queue_system ON koala_chat_send_queue
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));

ALTER TABLE koala_chat_send_queue_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_chat_send_queue_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY koala_chat_send_queue_marks_own ON koala_chat_send_queue_marks
  USING (koala_chat_send_queue_owned(space_id, user_id))
  WITH CHECK (koala_chat_send_queue_owned(space_id, user_id) AND EXISTS (
    SELECT 1 FROM threads t WHERE t.id = thread_id AND t."spaceId" = space_id
  ));
CREATE POLICY koala_chat_send_queue_marks_system ON koala_chat_send_queue_marks
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT, UPDATE, DELETE ON koala_chat_send_queue, koala_chat_send_queue_marks
  TO rakazo_app;

-- What a plain send does while the bot works: wait in the queue, or go into the running turn.
ALTER TABLE koala_appearance
  ADD COLUMN chat_send text NOT NULL DEFAULT 'queue' CHECK (chat_send IN ('queue', 'steer'));

COMMIT;
