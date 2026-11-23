-- Koala fork, memoria: ricerca unica (23/11/2026), asked by the owner: «ci deve essere anche
-- ricerca semantica […] anche se non mi ricordo la parola esatta trova il ricordo comunque».
-- One row per piece of text of every deposit (chat messages, sheets, agents' notes, practice
-- memory): the text of the piece and its fingerprint, both sealed like the content they come
-- from. Without pgvector: the app compares fingerprints exactly, space by space.
--
-- A piece is treated as its source:
-- - sealed with the space's content key (koalaText), or readable where the content is readable;
-- - seen only by who sees the source: the chat and agent barriers (threadId, messageId, botId,
--   and "createdAt", which carries the moment of the SOURCE so the chat reading window applies),
--   the row of the note document, the practice memory rule, the folder rule of the sheets;
-- - deleted with the source (foreign keys), or by the index sweep for sheets, which are files;
--   a message whose words change leaves the index at once (trigger at the end of this file).
-- Tenants only read. The index is written by the system (the sweep), never by a person.
--
-- Additive: two new tables and their policies. No existing row changes; nothing is deleted.
-- Reversible: dropping the two tables turns the search off; the index can be rebuilt from the
-- sources at any time (koala-memory-index.js).
BEGIN;

CREATE TABLE IF NOT EXISTS koala_memory_pieces (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  deposit TEXT NOT NULL CHECK (deposit IN ('chat', 'foglio', 'appunti', 'pratica')),
  -- The place: «message:<id>», «sheet:<path>», «note:<document>:<line>», «fact:<id>»,
  -- «passage:<id>», «episode:<id>». One place has one or more pieces.
  "sourceKey" TEXT NOT NULL CHECK (char_length("sourceKey") BETWEEN 1 AND 2000),
  piece INTEGER NOT NULL DEFAULT 0 CHECK (piece >= 0),
  -- What says whether the source changed: a document's revision, a file's time and size.
  "sourceVersion" TEXT NOT NULL DEFAULT '',
  "threadId" TEXT REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "messageId" TEXT REFERENCES messages(id) ON DELETE CASCADE ON UPDATE CASCADE,
  seq INTEGER,
  "botId" TEXT REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "documentId" TEXT REFERENCES memory_documents(id) ON DELETE CASCADE ON UPDATE CASCADE,
  line INTEGER,
  "practiceId" TEXT,
  "factId" TEXT REFERENCES koala_memory_facts(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "episodeId" TEXT REFERENCES koala_memory_episodes(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "passageId" TEXT REFERENCES koala_source_passages(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- Sheets: the path under the memory folder and its first folder, as the folder rule names it.
  path TEXT,
  folder TEXT,
  -- Sealed with the space's content key: the text of the piece (JSON with its title).
  content TEXT NOT NULL,
  -- Sealed like the text: 32-bit floats in base64. NULL until the model has read the piece.
  fingerprint TEXT,
  model TEXT,
  -- The moment of the source, not of the index: the chat reading window is checked on it.
  "createdAt" TIMESTAMP(3) NOT NULL,
  "indexedAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ((fingerprint IS NULL) = (model IS NULL)),
  CHECK (deposit <> 'chat' OR ("threadId" IS NOT NULL AND "messageId" IS NOT NULL AND seq IS NOT NULL)),
  CHECK (deposit <> 'appunti' OR ("documentId" IS NOT NULL AND line IS NOT NULL)),
  CHECK (deposit <> 'foglio' OR (path IS NOT NULL AND folder IS NOT NULL)),
  CHECK (deposit <> 'pratica' OR ("practiceId" IS NOT NULL
    AND num_nonnulls("factId", "episodeId", "passageId") = 1)),
  UNIQUE ("spaceId", "sourceKey", piece)
);
CREATE INDEX IF NOT EXISTS koala_memory_pieces_space_idx ON koala_memory_pieces ("spaceId", "indexedAt");
CREATE INDEX IF NOT EXISTS koala_memory_pieces_pending_idx ON koala_memory_pieces ("spaceId", "indexedAt")
  WHERE fingerprint IS NULL;
CREATE INDEX IF NOT EXISTS koala_memory_pieces_thread_idx ON koala_memory_pieces ("threadId") WHERE "threadId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS koala_memory_pieces_message_idx ON koala_memory_pieces ("messageId") WHERE "messageId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS koala_memory_pieces_bot_idx ON koala_memory_pieces ("botId") WHERE "botId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS koala_memory_pieces_document_idx ON koala_memory_pieces ("documentId") WHERE "documentId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS koala_memory_pieces_practice_idx ON koala_memory_pieces ("spaceId", "practiceId") WHERE "practiceId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS koala_memory_pieces_fact_idx ON koala_memory_pieces ("factId") WHERE "factId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS koala_memory_pieces_episode_idx ON koala_memory_pieces ("episodeId") WHERE "episodeId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS koala_memory_pieces_passage_idx ON koala_memory_pieces ("passageId") WHERE "passageId" IS NOT NULL;

ALTER TABLE koala_memory_pieces ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_memory_pieces_system ON koala_memory_pieces;
CREATE POLICY koala_memory_pieces_system ON koala_memory_pieces USING ((SELECT app_rls_bypass()));
-- A person of the space reads; nobody but the system writes.
DROP POLICY IF EXISTS koala_memory_pieces_read ON koala_memory_pieces;
CREATE POLICY koala_memory_pieces_read ON koala_memory_pieces FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND public.koala_company_role("spaceId", NULLIF(current_setting('app.user_id', true), '')) IS NOT NULL
);
-- The source decides. A note is seen with its document, practice memory with its row and its
-- practice, a sheet with its folder; a chat piece always names its message, which the chat
-- barriers below check.
DROP POLICY IF EXISTS koala_memory_pieces_source ON koala_memory_pieces;
CREATE POLICY koala_memory_pieces_source ON koala_memory_pieces AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR (
    ("documentId" IS NULL OR EXISTS (
      SELECT 1 FROM memory_documents d WHERE d.id = koala_memory_pieces."documentId" OFFSET 0))
    AND ("practiceId" IS NULL OR public.koala_memory_readable("spaceId", "practiceId"))
    AND ("factId" IS NULL OR EXISTS (
      SELECT 1 FROM koala_memory_facts f WHERE f.id = koala_memory_pieces."factId" OFFSET 0))
    AND ("episodeId" IS NULL OR EXISTS (
      SELECT 1 FROM koala_memory_episodes e WHERE e.id = koala_memory_pieces."episodeId" OFFSET 0))
    AND ("passageId" IS NULL OR EXISTS (
      SELECT 1 FROM koala_source_passages s WHERE s.id = koala_memory_pieces."passageId" OFFSET 0))
    AND (deposit <> 'foglio' OR public.koala_can_see_memory_folder(
      "spaceId", folder, NULLIF(current_setting('app.user_id', true), '')))
  )
);
GRANT SELECT, INSERT, UPDATE, DELETE ON koala_memory_pieces TO rakazo_app;
-- The table names a chat, a message and an agent: their restrictive barriers apply to it too.
SELECT public.koala_refresh_barriers(ARRAY['koala_memory_pieces']);

-- Where the sweep has arrived in each chat: the number of the last message it read. Messages
-- are read once, in the order they were written in their chat (seq), whatever their date says.
-- For the system only; the column is not named threadId because no person ever reads it.
CREATE TABLE IF NOT EXISTS koala_memory_index_chats (
  "chatThreadId" TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "lastSeq" INTEGER NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS koala_memory_index_chats_space_idx ON koala_memory_index_chats ("spaceId");
ALTER TABLE koala_memory_index_chats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_memory_index_chats_system ON koala_memory_index_chats;
CREATE POLICY koala_memory_index_chats_system ON koala_memory_index_chats USING ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, UPDATE, DELETE ON koala_memory_index_chats TO rakazo_app;

-- A message whose words change (a person corrects it, a card is answered) leaves the index at
-- once, and its chat is read again from that message: the index never keeps words that the
-- chat no longer shows.
CREATE OR REPLACE FUNCTION koala_memory_message_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.blocks IS DISTINCT FROM OLD.blocks THEN
    DELETE FROM public.koala_memory_pieces WHERE "messageId" = NEW.id;
    UPDATE public.koala_memory_index_chats
      SET "lastSeq" = NEW.seq - 1, "updatedAt" = clock_timestamp()
      WHERE "chatThreadId" = NEW."threadId" AND "lastSeq" >= NEW.seq;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION koala_memory_message_changed() FROM PUBLIC;
DROP TRIGGER IF EXISTS koala_memory_message_changed ON messages;
CREATE TRIGGER koala_memory_message_changed AFTER UPDATE OF blocks ON messages
  FOR EACH ROW EXECUTE FUNCTION koala_memory_message_changed();

COMMIT;
