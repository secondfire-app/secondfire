-- Koala fork, chat di pratica (20/11/2026), blocco B: the practice's agent in the chat.
-- Additive: one new table, functions and policies. No row is changed.
-- The company decides whether an agent takes part in the chat of a practice, and which one.
-- The agent answers a person's question in the chat; its answer is written with the identity of
-- the person who asked (whose model connection paid for it) and only once per question.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_practice_chats (
  "practiceId" TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  -- The agent of the chat; null when the company took it out.
  "botId" TEXT REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);

-- The agent belongs to the practice's company and is not archived.
CREATE OR REPLACE FUNCTION koala_practice_chat_agent_row() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."botId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bots b
      WHERE b.id = NEW."botId" AND b."spaceId" = NEW."spaceId" AND b."archivedAt" IS NULL) THEN
    RAISE EXCEPTION 'koala practice chat: the agent is not of this company' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."practiceId" IS DISTINCT FROM OLD."practiceId"
      OR NEW."spaceId" IS DISTINCT FROM OLD."spaceId") THEN
    RAISE EXCEPTION 'koala practice chat: owner columns are fixed' USING ERRCODE = '23514';
  END IF;
  NEW."updatedAt" := CURRENT_TIMESTAMP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_practice_chat_agent_row ON koala_practice_chats;
CREATE TRIGGER koala_practice_chat_agent_row BEFORE INSERT OR UPDATE ON koala_practice_chats
  FOR EACH ROW EXECUTE FUNCTION koala_practice_chat_agent_row();

-- The agent taking part in a chat this person sees. Read past the agent barrier on purpose: the
-- consultant must know an agent answers there, never anything else about it.
CREATE OR REPLACE FUNCTION koala_practice_chat_agent(target_practice TEXT) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c."botId" FROM public.koala_practice_chats c
    JOIN public.bots b ON b.id = c."botId" AND b."spaceId" = c."spaceId" AND b."archivedAt" IS NULL
  WHERE c."practiceId" = target_practice
    AND target_practice IN (SELECT public.koala_practice_chat_visible())
$$;

-- How the chat shows that agent: its name, colour and koala, nothing else.
CREATE OR REPLACE FUNCTION koala_practice_chat_agent_card(target_practice TEXT)
RETURNS TABLE (name TEXT, color TEXT, "koalaAppearance" JSONB)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT b.name, b.color, b."koalaAppearance" FROM public.bots b
  WHERE b.id = public.koala_practice_chat_agent(target_practice)
$$;

ALTER TABLE koala_practice_chats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_practice_chat_system ON koala_practice_chats;
CREATE POLICY koala_practice_chat_system ON koala_practice_chats USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_chat_read ON koala_practice_chats;
CREATE POLICY koala_practice_chat_read ON koala_practice_chats FOR SELECT
  USING ("practiceId" IN (SELECT koala_practice_chat_visible()));
-- Who manages the practice puts an agent in its chat or takes it out.
DROP POLICY IF EXISTS koala_practice_chat_write ON koala_practice_chats;
CREATE POLICY koala_practice_chat_write ON koala_practice_chats FOR INSERT WITH CHECK (
  koala_practice_can_manage("practiceId")
  AND "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_practice_chat_update ON koala_practice_chats;
CREATE POLICY koala_practice_chat_update ON koala_practice_chats FOR UPDATE
  USING (koala_practice_can_manage("practiceId"))
  WITH CHECK (koala_practice_can_manage("practiceId")
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_practice_chat_delete ON koala_practice_chats;
CREATE POLICY koala_practice_chat_delete ON koala_practice_chats AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));
-- A chat names an agent: the agent barrier applies to the row like to any other.
SELECT public.koala_refresh_barriers(ARRAY['koala_practice_chats']);

-- A question this person asked in the chat of that practice (read by a function: a policy of the
-- messages may not read the messages again).
CREATE OR REPLACE FUNCTION koala_practice_chat_own_question(target_practice TEXT, question TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.koala_practice_messages q
    WHERE q.id = question AND q."practiceId" = target_practice AND q.kind = 'person'
      AND q."authorUserId" = NULLIF(current_setting('app.user_id', true), '')
      AND target_practice IN (SELECT public.koala_practice_chat_visible()))
$$;

-- The agent's answer: to a question the same person asked in that chat, once, while an agent is
-- in the chat. It carries no document; its citations are checked by the server.
DROP POLICY IF EXISTS koala_practice_chat_answer ON koala_practice_messages;
CREATE POLICY koala_practice_chat_answer ON koala_practice_messages FOR INSERT WITH CHECK (
  kind = 'agent' AND koala_practice_chat_writable("practiceId")
  AND koala_practice_chat_agent("practiceId") IS NOT NULL
  AND "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND "authorUserId" = NULLIF(current_setting('app.user_id', true), '')
  AND "sourceVersionId" IS NULL
  AND koala_practice_chat_own_question("practiceId", "replyToId"));

REVOKE ALL ON FUNCTION koala_practice_chat_agent_row() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_chat_agent(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_chat_agent_card(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_chat_own_question(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_practice_chat_own_question(TEXT, TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_practice_chat_agent(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_practice_chat_agent_card(TEXT) TO rakazo_app;
COMMIT;
