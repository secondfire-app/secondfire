-- Koala fork, memoria pulita (23/11/2026). The owner's rule: «la memoria va tenuta sempre pulita e
-- se c'è un doppione va eliminato». The keeper now removes duplicates and superseded entries from
-- the memory documents and deletes identical copies of sheets. Nothing is lost without a trace:
-- every cleaning leaves a row here with what was removed and why, and a person can bring it back.
--
-- Additive: two new tables, one nullable column, two wider checks. No existing row changes.
--
-- Who sees what:
--   cleanings  a person sees the cleaning of a memory document only when the database shows them
--              that document (same tenant, same private-chat and agent barriers), and the cleaning
--              of a sheet only when they may see its folder; never guests or consultants. The
--              keeper writes them as the person who turned it on. A person brings one back once,
--              by their own request. Nobody deletes them.
--   due        which documents went past their cap and wait for the keeper: service only.
--   requests   a question about a memory document follows that document's barriers too.
--   runs       a read-only preview is a run of its own kind; it never changes a document.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_memory_cleanings (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "keeperRunId" TEXT REFERENCES koala_memory_keeper_runs(id) ON DELETE SET NULL ON UPDATE CASCADE,
  target TEXT NOT NULL CHECK (target IN ('document', 'sheet')),
  -- A memory document: the trace follows it, and goes with it when the document is deleted.
  "documentId" TEXT REFERENCES memory_documents(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- The document's path, or the path of the deleted sheet.
  path TEXT NOT NULL CHECK (length(path) <= 1024),
  -- A sheet's top folder, lower case; '' for a sheet at the root, which is common to the space.
  folder TEXT,
  -- The revisions around the cleaning: a number for a document, the file's revision for a sheet.
  "revisionBefore" TEXT NOT NULL,
  "revisionAfter" TEXT,
  "removedCount" INTEGER NOT NULL DEFAULT 0 CHECK ("removedCount" >= 0),
  "rewrittenCount" INTEGER NOT NULL DEFAULT 0 CHECK ("rewrittenCount" >= 0),
  "bytesBefore" INTEGER NOT NULL DEFAULT 0,
  "bytesAfter" INTEGER NOT NULL DEFAULT 0,
  -- What was removed and why, as JSON; sealed with the space key when content encryption is on.
  detail TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied', 'undone')),
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "undoneByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "undoneAt" TIMESTAMPTZ,
  CHECK ((target = 'document') = ("documentId" IS NOT NULL)),
  CHECK ((target = 'sheet') = (folder IS NOT NULL)),
  CHECK ((status = 'undone') = ("undoneAt" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS koala_memory_cleanings_space_time
  ON koala_memory_cleanings ("spaceId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS koala_memory_cleanings_document
  ON koala_memory_cleanings ("documentId", "createdAt" DESC) WHERE "documentId" IS NOT NULL;

-- A cleaning is evidence: only its answer changes, once.
CREATE OR REPLACE FUNCTION koala_memory_cleaning_fixed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.status <> 'applied' THEN
    RAISE EXCEPTION 'Koala: una pulizia già riportata indietro non cambia' USING ERRCODE = '42501';
  END IF;
  IF (NEW.id, NEW."spaceId", NEW.target, NEW."documentId", NEW.path, NEW.folder,
      NEW."revisionBefore", NEW."revisionAfter", NEW."removedCount", NEW."rewrittenCount",
      NEW."bytesBefore", NEW."bytesAfter", NEW.detail, NEW."createdByUserId", NEW."createdAt",
      NEW."keeperRunId")
     IS DISTINCT FROM
     (OLD.id, OLD."spaceId", OLD.target, OLD."documentId", OLD.path, OLD.folder,
      OLD."revisionBefore", OLD."revisionAfter", OLD."removedCount", OLD."rewrittenCount",
      OLD."bytesBefore", OLD."bytesAfter", OLD.detail, OLD."createdByUserId", OLD."createdAt",
      OLD."keeperRunId") THEN
    RAISE EXCEPTION 'Koala: la traccia di una pulizia non cambia' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_memory_cleaning_fixed ON koala_memory_cleanings;
CREATE TRIGGER koala_memory_cleaning_fixed BEFORE UPDATE ON koala_memory_cleanings
  FOR EACH ROW EXECUTE FUNCTION koala_memory_cleaning_fixed();
REVOKE ALL ON FUNCTION koala_memory_cleaning_fixed() FROM PUBLIC;

-- The row is visible exactly when its document or its folder is.
CREATE OR REPLACE FUNCTION koala_memory_cleaning_visible(target_space TEXT, target_kind TEXT,
  target_document TEXT, target_folder TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_practice_insider(target_space) AND CASE target_kind
    -- memory_documents answers under the caller's own row security: tenant, private chats, agents.
    WHEN 'document' THEN EXISTS (SELECT 1 FROM public.memory_documents d
      WHERE d.id = target_document AND d."spaceId" = target_space)
    WHEN 'sheet' THEN target_folder = '' OR public.koala_can_see_memory_folder(target_space,
      target_folder, NULLIF(current_setting('app.user_id', true), ''))
    ELSE false END
$$;
REVOKE ALL ON FUNCTION koala_memory_cleaning_visible(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_memory_cleaning_visible(TEXT, TEXT, TEXT, TEXT) TO rakazo_app;

ALTER TABLE koala_memory_cleanings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_cleaning_system ON koala_memory_cleanings;
CREATE POLICY koala_cleaning_system ON koala_memory_cleanings USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_cleaning_read ON koala_memory_cleanings;
CREATE POLICY koala_cleaning_read ON koala_memory_cleanings FOR SELECT
  USING (koala_memory_cleaning_visible("spaceId", target, "documentId", folder));
DROP POLICY IF EXISTS koala_cleaning_insert ON koala_memory_cleanings;
CREATE POLICY koala_cleaning_insert ON koala_memory_cleanings FOR INSERT
  WITH CHECK (status = 'applied'
    AND koala_memory_cleaning_visible("spaceId", target, "documentId", folder)
    AND "createdByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_cleaning_update ON koala_memory_cleanings;
CREATE POLICY koala_cleaning_update ON koala_memory_cleanings FOR UPDATE
  USING (koala_memory_cleaning_visible("spaceId", target, "documentId", folder)
    AND koala_practice_person_request())
  WITH CHECK (koala_memory_cleaning_visible("spaceId", target, "documentId", folder)
    AND koala_practice_person_request()
    AND "undoneByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_cleaning_delete ON koala_memory_cleanings;
CREATE POLICY koala_cleaning_delete ON koala_memory_cleanings AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

-- Documents past their cap wait here for the keeper. The worker that saved the entry writes the
-- row with its system connection; the keeper then looks at the document as the person who turned
-- it on, and finds it only if that person may read it.
CREATE TABLE IF NOT EXISTS koala_memory_cleaning_due (
  "documentId" TEXT PRIMARY KEY REFERENCES memory_documents(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "requestedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The last time the keeper tried: one try a day for each document, whatever it found.
  "triedAt" TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS koala_memory_cleaning_due_space ON koala_memory_cleaning_due ("spaceId");
ALTER TABLE koala_memory_cleaning_due ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_cleaning_due_system ON koala_memory_cleaning_due;
CREATE POLICY koala_cleaning_due_system ON koala_memory_cleaning_due
  USING ((SELECT app_rls_bypass()));

-- A question about a memory document is seen only by who may read that document.
ALTER TABLE koala_memory_keeper_requests ADD COLUMN IF NOT EXISTS "documentId" TEXT
  REFERENCES memory_documents(id) ON DELETE CASCADE ON UPDATE CASCADE;
DROP POLICY IF EXISTS koala_keeper_document ON koala_memory_keeper_requests;
CREATE POLICY koala_keeper_document ON koala_memory_keeper_requests AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR "documentId" IS NULL
    OR EXISTS (SELECT 1 FROM memory_documents d WHERE d.id = "documentId"))
  WITH CHECK ((SELECT app_rls_bypass()) OR "documentId" IS NULL
    OR EXISTS (SELECT 1 FROM memory_documents d WHERE d.id = "documentId"));

CREATE OR REPLACE FUNCTION koala_memory_keeper_request_fixed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.status <> 'open' THEN
    RAISE EXCEPTION 'Koala: una richiesta di revisione chiusa non cambia' USING ERRCODE = '42501';
  END IF;
  IF (NEW.id, NEW."spaceId", NEW.kind, NEW.fingerprint, NEW."firstPath", NEW."firstRevision",
      NEW."firstQuote", NEW."secondPath", NEW."secondRevision", NEW."secondQuote", NEW.question,
      NEW."botId", NEW."ruleKind", NEW.situation, NEW."proposedRule", NEW."createdByUserId",
      NEW."createdAt", NEW."keeperRunId", NEW."documentId")
     IS DISTINCT FROM
     (OLD.id, OLD."spaceId", OLD.kind, OLD.fingerprint, OLD."firstPath", OLD."firstRevision",
      OLD."firstQuote", OLD."secondPath", OLD."secondRevision", OLD."secondQuote", OLD.question,
      OLD."botId", OLD."ruleKind", OLD.situation, OLD."proposedRule", OLD."createdByUserId",
      OLD."createdAt", OLD."keeperRunId", OLD."documentId") THEN
    RAISE EXCEPTION 'Koala: le fonti di una richiesta di revisione non cambiano' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

-- A read-only preview: asked by a person (or the operator), then run by the service. It keeps
-- counts for each agent, never a word of a document, and may be given its own ceiling of calls.
-- The cleaning has its own switch, off until a person turns it on: a space where the keeper was
-- already on does not start removing entries the night after this update.
ALTER TABLE koala_memory_keeper_settings ADD COLUMN IF NOT EXISTS cleaning BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE koala_memory_keeper_runs ADD COLUMN IF NOT EXISTS preview JSONB;
ALTER TABLE koala_memory_keeper_runs ADD COLUMN IF NOT EXISTS "maxModelCalls" INTEGER
  CHECK ("maxModelCalls" IS NULL OR "maxModelCalls" >= 0);
ALTER TABLE koala_memory_keeper_runs DROP CONSTRAINT IF EXISTS koala_memory_keeper_runs_kind_check;
ALTER TABLE koala_memory_keeper_runs ADD CONSTRAINT koala_memory_keeper_runs_kind_check
  CHECK (kind IN ('nightly', 'weekly', 'preview', 'cap'));
ALTER TABLE koala_memory_keeper_runs DROP CONSTRAINT IF EXISTS koala_memory_keeper_runs_status_check;
ALTER TABLE koala_memory_keeper_runs ADD CONSTRAINT koala_memory_keeper_runs_status_check
  CHECK (status IN ('requested', 'running', 'finished', 'failed', 'stopped'));
-- One nightly and one weekly run for each space and day, as before; a preview or a cleaning of
-- documents past their cap can happen more than once a day.
ALTER TABLE koala_memory_keeper_runs
  DROP CONSTRAINT IF EXISTS "koala_memory_keeper_runs_spaceId_kind_runDate_key";
CREATE UNIQUE INDEX IF NOT EXISTS koala_memory_keeper_runs_one_a_day
  ON koala_memory_keeper_runs ("spaceId", kind, "runDate") WHERE kind IN ('nightly', 'weekly');
-- Only one preview waits or runs at a time in a space.
CREATE UNIQUE INDEX IF NOT EXISTS koala_memory_keeper_runs_one_preview
  ON koala_memory_keeper_runs ("spaceId") WHERE kind = 'preview' AND status IN ('requested', 'running');

COMMIT;
