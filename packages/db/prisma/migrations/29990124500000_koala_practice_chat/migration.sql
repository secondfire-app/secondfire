-- Koala fork, chat di pratica (20/11/2026), blocco A: the dedicated chat of a practice between
-- the company and the consultant invited to that practice. Additive: new functions, tables and
-- policies. New permissive INSERT policies on the sources of a practice (and their blind search
-- words) let an invited consultant bring a document into the chat, only as external content.
-- No row is changed.
BEGIN;

-- Who sees the chat of a practice: the owner and administrators of the company, the company
-- people assigned to the practice, and the consultants invited to it whose assignment to the
-- company is still active (koala_visible_practices checks both). A guest invited to the practice
-- does not: the chat is between the company and its consultant. Only a person's own request
-- reads it: background work, whatever practices it was given, never does.
CREATE OR REPLACE FUNCTION koala_practice_chat_visible() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT p.id FROM public.koala_practices p
  WHERE public.koala_practice_person_request()
    AND p.id IN (SELECT public.koala_visible_practices())
    AND (public.koala_practice_space_manager(p."spaceId") OR EXISTS (
      SELECT 1 FROM public.koala_practice_members pm
      WHERE pm."practiceId" = p.id AND pm."spaceId" = p."spaceId" AND pm."removedAt" IS NULL
        AND pm."userId" = NULLIF(current_setting('app.user_id', true), '')
        AND pm.role IN ('member', 'consultant')))
$$;

-- The caller takes part as the consultant: they see the chat without being a company person.
CREATE OR REPLACE FUNCTION koala_practice_chat_consultant(target_practice TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.koala_practices p
    WHERE p.id = target_practice AND p.id IN (SELECT public.koala_practice_chat_visible())
      AND NOT public.koala_practice_insider(p."spaceId"))
$$;

-- Writing in the chat: whoever sees it, while the practice is open.
CREATE OR REPLACE FUNCTION koala_practice_chat_writable(target_practice TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.koala_practices p
    WHERE p.id = target_practice AND p.status = 'open'
      AND p.id IN (SELECT public.koala_practice_chat_visible()))
$$;

CREATE TABLE IF NOT EXISTS koala_practice_messages (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  -- person: written by a person; agent: the practice's agent answering a person's question.
  kind TEXT NOT NULL CHECK (kind IN ('person', 'agent')),
  -- The person who wrote, or who asked the agent (their model connection paid for the answer).
  "authorUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  -- Set by the database from who writes: the company or the consultant.
  side TEXT NOT NULL CHECK (side IN ('company', 'consultant')),
  -- Sealed with the company key when content encryption is on.
  text TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 60000),
  -- A document shared with the message: a version of a source of the same practice.
  "sourceVersionId" TEXT,
  -- The person's question this agent message answers.
  "replyToId" TEXT,
  -- The agent's name as the chat showed it when it answered.
  "agentName" TEXT CHECK ("agentName" IS NULL OR char_length("agentName") <= 200),
  -- The passages an agent answer cites (ids of koala_source_passages of the same practice).
  citations JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(citations) = 'array'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("spaceId", "practiceId", id),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("spaceId", "practiceId", "replyToId") REFERENCES koala_practice_messages("spaceId", "practiceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ((kind = 'agent') = ("replyToId" IS NOT NULL)),
  CHECK (kind = 'agent' OR ("agentName" IS NULL AND citations = '[]'::jsonb))
);
CREATE INDEX IF NOT EXISTS koala_practice_messages_practice_idx ON koala_practice_messages("practiceId", "createdAt", id);
-- One answer of the agent for each question.
CREATE UNIQUE INDEX IF NOT EXISTS koala_practice_messages_reply_key ON koala_practice_messages("replyToId") WHERE "replyToId" IS NOT NULL;

CREATE TABLE IF NOT EXISTS koala_practice_requests (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  -- Sealed with the company key when content encryption is on.
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 8000),
  -- Who asked: the company or the consultant. Set by the database.
  side TEXT NOT NULL CHECK (side IN ('company', 'consultant')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'waiting', 'done')),
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  UNIQUE ("spaceId", "practiceId", id),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_practice_requests_practice_idx ON koala_practice_requests("practiceId", "updatedAt");

-- The side comes from who writes, never from the row; a shared document belongs to the practice.
CREATE OR REPLACE FUNCTION koala_practice_chat_row() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  NEW.side := CASE WHEN public.koala_practice_chat_consultant(NEW."practiceId") THEN 'consultant' ELSE 'company' END;
  IF TG_TABLE_NAME = 'koala_practice_messages' THEN
    IF NEW."sourceVersionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.koala_source_versions v
        WHERE v.id = NEW."sourceVersionId" AND v."spaceId" = NEW."spaceId" AND v."practiceId" = NEW."practiceId") THEN
      RAISE EXCEPTION 'koala practice chat: the document is not in this practice' USING ERRCODE = '23514';
    END IF;
  ELSE
    NEW.status := 'open';
    NEW."updatedAt" := NEW."createdAt";
    NEW."updatedByUserId" := NEW."createdByUserId";
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_practice_chat_row ON koala_practice_messages;
CREATE TRIGGER koala_practice_chat_row BEFORE INSERT ON koala_practice_messages
  FOR EACH ROW EXECUTE FUNCTION koala_practice_chat_row();
DROP TRIGGER IF EXISTS koala_practice_chat_row ON koala_practice_requests;
CREATE TRIGGER koala_practice_chat_row BEFORE INSERT ON koala_practice_requests
  FOR EACH ROW EXECUTE FUNCTION koala_practice_chat_row();

-- A message is never rewritten. Removing an account only forgets who wrote it.
CREATE OR REPLACE FUNCTION koala_practice_message_fixed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."authorUserId" IS NULL
    AND (to_jsonb(NEW) - 'authorUserId') = (to_jsonb(OLD) - 'authorUserId') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'koala practice chat: a message is never rewritten' USING ERRCODE = '23514';
END $$;
DROP TRIGGER IF EXISTS koala_practice_message_fixed ON koala_practice_messages;
CREATE TRIGGER koala_practice_message_fixed BEFORE UPDATE ON koala_practice_messages
  FOR EACH ROW EXECUTE FUNCTION koala_practice_message_fixed();

-- Of a request only the state moves; the database writes when and who.
CREATE OR REPLACE FUNCTION koala_practice_request_state() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['status', 'updatedAt', 'updatedByUserId', 'createdByUserId'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'updatedAt', 'updatedByUserId', 'createdByUserId'])
    OR (NEW."createdByUserId" IS DISTINCT FROM OLD."createdByUserId" AND NEW."createdByUserId" IS NOT NULL) THEN
    RAISE EXCEPTION 'koala practice chat: only the state of a request changes' USING ERRCODE = '23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW."updatedAt" := CURRENT_TIMESTAMP;
    NEW."updatedByUserId" := NULLIF(current_setting('app.user_id', true), '');
  ELSE
    -- The state did not move (at most an account was forgotten): keep when and who.
    NEW."updatedAt" := OLD."updatedAt";
    IF NEW."updatedByUserId" IS NOT NULL THEN
      NEW."updatedByUserId" := OLD."updatedByUserId";
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_practice_request_state ON koala_practice_requests;
CREATE TRIGGER koala_practice_request_state BEFORE UPDATE ON koala_practice_requests
  FOR EACH ROW EXECUTE FUNCTION koala_practice_request_state();

DROP TRIGGER IF EXISTS koala_practice_fixed_owner ON koala_practice_requests;
CREATE TRIGGER koala_practice_fixed_owner BEFORE UPDATE ON koala_practice_requests
  FOR EACH ROW EXECUTE FUNCTION koala_practice_fixed_owner();

ALTER TABLE koala_practice_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_practice_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_practice_chat_system ON koala_practice_messages;
CREATE POLICY koala_practice_chat_system ON koala_practice_messages USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_chat_read ON koala_practice_messages;
CREATE POLICY koala_practice_chat_read ON koala_practice_messages FOR SELECT
  USING ("practiceId" IN (SELECT koala_practice_chat_visible()));
DROP POLICY IF EXISTS koala_practice_chat_write ON koala_practice_messages;
CREATE POLICY koala_practice_chat_write ON koala_practice_messages FOR INSERT WITH CHECK (
  kind = 'person' AND koala_practice_chat_writable("practiceId")
  AND "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND "authorUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_practice_chat_delete ON koala_practice_messages;
CREATE POLICY koala_practice_chat_delete ON koala_practice_messages AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

DROP POLICY IF EXISTS koala_practice_chat_system ON koala_practice_requests;
CREATE POLICY koala_practice_chat_system ON koala_practice_requests USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_chat_read ON koala_practice_requests;
CREATE POLICY koala_practice_chat_read ON koala_practice_requests FOR SELECT
  USING ("practiceId" IN (SELECT koala_practice_chat_visible()));
DROP POLICY IF EXISTS koala_practice_chat_write ON koala_practice_requests;
CREATE POLICY koala_practice_chat_write ON koala_practice_requests FOR INSERT WITH CHECK (
  koala_practice_chat_writable("practiceId")
  AND "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND "createdByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_practice_chat_update ON koala_practice_requests;
CREATE POLICY koala_practice_chat_update ON koala_practice_requests FOR UPDATE
  USING (koala_practice_chat_writable("practiceId")) WITH CHECK (koala_practice_chat_writable("practiceId"));
DROP POLICY IF EXISTS koala_practice_chat_delete ON koala_practice_requests;
CREATE POLICY koala_practice_chat_delete ON koala_practice_requests AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

-- A consultant in the chat may bring a document of their own into the practice: as external
-- content, by upload, a new source they created. Confirming facts, adding to a company
-- document and every other contribution stay with koala_practice_can_contribute, unchanged.
CREATE OR REPLACE FUNCTION koala_practice_chat_consultant_upload(target_practice TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_practice_chat_writable(target_practice)
    AND public.koala_practice_chat_consultant(target_practice)
$$;
DROP POLICY IF EXISTS koala_practice_chat_upload ON koala_sources;
CREATE POLICY koala_practice_chat_upload ON koala_sources FOR INSERT WITH CHECK (
  koala_practice_chat_consultant_upload("practiceId") AND "revokedAt" IS NULL
  AND "createdByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_practice_chat_upload ON koala_source_versions;
CREATE POLICY koala_practice_chat_upload ON koala_source_versions FOR INSERT WITH CHECK (
  koala_practice_chat_consultant_upload("practiceId") AND "revokedAt" IS NULL
  AND origin = 'external' AND channel = 'upload'
  AND "broughtByUserId" = NULLIF(current_setting('app.user_id', true), '')
  AND "sourceId" IN (SELECT s.id FROM koala_sources s
    WHERE s."practiceId" = koala_source_versions."practiceId"
      AND s."createdByUserId" = NULLIF(current_setting('app.user_id', true), '')));
DROP POLICY IF EXISTS koala_practice_chat_upload ON koala_source_passages;
CREATE POLICY koala_practice_chat_upload ON koala_source_passages FOR INSERT WITH CHECK (
  koala_practice_chat_consultant_upload("practiceId")
  AND "versionId" IN (SELECT v.id FROM koala_source_versions v
    WHERE v."practiceId" = koala_source_passages."practiceId" AND v.origin = 'external'
      AND v."broughtByUserId" = NULLIF(current_setting('app.user_id', true), '')));

-- With content encryption on, a passage brings its blind search words
-- (koala_memory_search_terms): for the consultant's own external passages only.
DROP POLICY IF EXISTS koala_practice_chat_upload ON koala_memory_search_terms;
CREATE POLICY koala_practice_chat_upload ON koala_memory_search_terms FOR INSERT WITH CHECK (
  kind = 'passage' AND koala_practice_chat_consultant_upload("practiceId")
  AND "itemId" IN (SELECT p.id FROM koala_source_passages p
    JOIN koala_source_versions v ON v.id = p."versionId"
    WHERE p."practiceId" = koala_memory_search_terms."practiceId" AND v.origin = 'external'
      AND v."broughtByUserId" = NULLIF(current_setting('app.user_id', true), '')));

REVOKE ALL ON FUNCTION koala_practice_chat_visible() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_chat_consultant(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_chat_writable(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_chat_consultant_upload(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_chat_row() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_message_fixed() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_request_state() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_practice_chat_visible() TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_practice_chat_consultant(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_practice_chat_writable(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_practice_chat_consultant_upload(TEXT) TO rakazo_app;
COMMIT;
