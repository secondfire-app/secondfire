-- Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026), experimental.
-- The owner's rule: one writer of the memory, invisible; agents no longer write it. One switch
-- per space, off by default: with it off nothing here is ever read and Koala behaves as before.
--
-- Additive: five new tables and their policies. No existing row changes; nothing is deleted.
--
-- Who sees what:
--   settings  every full person of the company reads the switch; only the owner and the company
--             administrators change it, by their own request. The row keeps who did: the writer
--             reaches a model through that person's connection, and through no other.
--   due       which chats wait for the writer, and up to which message it has read: service only.
--   passes    one row for each pass of the writer, with counts and never a word of a chat or of
--             the memory: service only.
--   notes     what an agent asked the writer to remember, until the writer reads it: service only.
--             The text is sealed with the space key when content encryption is on.
--   previews  a count of what the one-time rewrite of the memory would change, asked by the owner
--             or an administrator before turning the writer on. Numbers only, never a word; read
--             and asked only by them. Nothing is rewritten.
-- The three service tables name a chat: the restrictive barriers of chats and agents apply too.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_memory_writer_settings (
  "spaceId" TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  -- Whose model connection the writer uses: the person who turned it on. Without one it waits.
  "modelUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION koala_memory_writer_stamp() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  NEW."updatedAt" := clock_timestamp();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION koala_memory_writer_stamp() FROM PUBLIC;

DROP TRIGGER IF EXISTS koala_memory_writer_stamp ON koala_memory_writer_settings;
CREATE TRIGGER koala_memory_writer_stamp BEFORE INSERT OR UPDATE ON koala_memory_writer_settings
  FOR EACH ROW EXECUTE FUNCTION koala_memory_writer_stamp();

ALTER TABLE koala_memory_writer_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_memory_writer_system ON koala_memory_writer_settings;
CREATE POLICY koala_memory_writer_system ON koala_memory_writer_settings
  USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_memory_writer_read ON koala_memory_writer_settings;
CREATE POLICY koala_memory_writer_read ON koala_memory_writer_settings FOR SELECT
  USING (koala_practice_insider("spaceId"));
-- The person who turns it on lends their own connection, never another person's.
DROP POLICY IF EXISTS koala_memory_writer_insert ON koala_memory_writer_settings;
CREATE POLICY koala_memory_writer_insert ON koala_memory_writer_settings FOR INSERT
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), '')
    AND ("modelUserId" IS NULL OR "modelUserId" = NULLIF(current_setting('app.user_id', true), '')));
DROP POLICY IF EXISTS koala_memory_writer_update ON koala_memory_writer_settings;
CREATE POLICY koala_memory_writer_update ON koala_memory_writer_settings FOR UPDATE
  USING (koala_practice_space_manager("spaceId") AND koala_practice_person_request())
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), '')
    AND ("modelUserId" IS NULL OR "modelUserId" = NULLIF(current_setting('app.user_id', true), '')));

-- One row for each chat the writer has to read, or has read. The mark (`readSeq`) moves only in
-- the transaction that saves what the pass wrote: a pass done twice never writes twice.
CREATE TABLE IF NOT EXISTS koala_memory_writer_due (
  "threadId" TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- The last message the writer has read; the next pass starts after it. The first message of a
  -- chat is number 0: -1 means nothing was read yet.
  "readSeq" INTEGER NOT NULL DEFAULT -1 CHECK ("readSeq" >= -1),
  -- The last message that was in the chat when it was queued.
  "queuedSeq" INTEGER NOT NULL DEFAULT 0 CHECK ("queuedSeq" >= 0),
  -- A person asked to remember, an agent left a note, or a routine ended: no waiting for silence.
  urgent BOOLEAN NOT NULL DEFAULT false,
  -- When the first message still to read was queued: a chat that never goes quiet is read anyway.
  "firstAt" TIMESTAMPTZ,
  -- When the pass may start; NULL when nothing waits.
  "dueAt" TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'waiting', 'running', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  "startedAt" TIMESTAMPTZ,
  -- Why the last pass failed, for the operator: a short reason, never a word of the chat.
  error TEXT CHECK (error IS NULL OR length(error) <= 300),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'waiting') = ("dueAt" IS NOT NULL)),
  CHECK ((status = 'running') = ("startedAt" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS koala_memory_writer_due_ready
  ON koala_memory_writer_due ("dueAt") WHERE status = 'waiting';
-- One writer at a time in a space: the database refuses a second pass, whoever asks.
CREATE UNIQUE INDEX IF NOT EXISTS koala_memory_writer_due_one_running
  ON koala_memory_writer_due ("spaceId") WHERE status = 'running';
ALTER TABLE koala_memory_writer_due ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_memory_writer_due_system ON koala_memory_writer_due;
CREATE POLICY koala_memory_writer_due_system ON koala_memory_writer_due
  USING ((SELECT app_rls_bypass()));

CREATE TABLE IF NOT EXISTS koala_memory_writer_passes (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "threadId" TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "fromSeq" INTEGER NOT NULL,
  "throughSeq" INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('written', 'nothing', 'closed', 'failed', 'budget')),
  added INTEGER NOT NULL DEFAULT 0 CHECK (added >= 0),
  replaced INTEGER NOT NULL DEFAULT 0 CHECK (replaced >= 0),
  removed INTEGER NOT NULL DEFAULT 0 CHECK (removed >= 0),
  refused INTEGER NOT NULL DEFAULT 0 CHECK (refused >= 0),
  "modelCalls" INTEGER NOT NULL DEFAULT 0 CHECK ("modelCalls" >= 0),
  millis INTEGER NOT NULL DEFAULT 0 CHECK (millis >= 0),
  error TEXT CHECK (error IS NULL OR length(error) <= 300),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS koala_memory_writer_passes_space_time
  ON koala_memory_writer_passes ("spaceId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS koala_memory_writer_passes_thread
  ON koala_memory_writer_passes ("threadId", "createdAt" DESC);
ALTER TABLE koala_memory_writer_passes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_memory_writer_passes_system ON koala_memory_writer_passes;
CREATE POLICY koala_memory_writer_passes_system ON koala_memory_writer_passes
  USING ((SELECT app_rls_bypass()));

-- The count before the passage: asked by a person, run by the service with that person's model,
-- kept as numbers. One waits or runs at a time in a space.
CREATE TABLE IF NOT EXISTS koala_memory_writer_previews (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "requestedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  status TEXT NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'running', 'finished', 'failed')),
  "maxModelCalls" INTEGER NOT NULL DEFAULT 30 CHECK ("maxModelCalls" BETWEEN 0 AND 200),
  counts JSONB,
  error TEXT CHECK (error IS NULL OR length(error) <= 300),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "startedAt" TIMESTAMPTZ,
  "finishedAt" TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS koala_memory_writer_previews_space_time
  ON koala_memory_writer_previews ("spaceId", "createdAt" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS koala_memory_writer_previews_one_open
  ON koala_memory_writer_previews ("spaceId") WHERE status IN ('requested', 'running');
ALTER TABLE koala_memory_writer_previews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_memory_writer_previews_system ON koala_memory_writer_previews;
CREATE POLICY koala_memory_writer_previews_system ON koala_memory_writer_previews
  USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_memory_writer_previews_read ON koala_memory_writer_previews;
CREATE POLICY koala_memory_writer_previews_read ON koala_memory_writer_previews FOR SELECT
  USING (koala_practice_space_manager("spaceId"));
DROP POLICY IF EXISTS koala_memory_writer_previews_insert ON koala_memory_writer_previews;
CREATE POLICY koala_memory_writer_previews_insert ON koala_memory_writer_previews FOR INSERT
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND status = 'requested' AND counts IS NULL AND error IS NULL
    AND "requestedByUserId" = NULLIF(current_setting('app.user_id', true), ''));

-- With the switch on an agent no longer writes the memory: it leaves a line for the writer, which
-- reads it with the chat and treats it as something the agent found, never as what a person said.
CREATE TABLE IF NOT EXISTS koala_memory_writer_notes (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "threadId" TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "botId" TEXT REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "runId" TEXT REFERENCES runs(id) ON DELETE SET NULL ON UPDATE CASCADE,
  content TEXT NOT NULL,
  -- The turn had read a text from outside, or no person had started it: a finding to confirm.
  outside BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- When the writer read it; a read note is never read again.
  "readAt" TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS koala_memory_writer_notes_waiting
  ON koala_memory_writer_notes ("threadId", "createdAt") WHERE "readAt" IS NULL;
ALTER TABLE koala_memory_writer_notes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_memory_writer_notes_system ON koala_memory_writer_notes;
CREATE POLICY koala_memory_writer_notes_system ON koala_memory_writer_notes
  USING ((SELECT app_rls_bypass()));

SELECT public.koala_refresh_barriers(ARRAY['koala_memory_writer_due', 'koala_memory_writer_passes',
  'koala_memory_writer_notes']);

COMMIT;
