-- Koala fork, custode della memoria: whether the keeper is on in a space, the register of its
-- runs and the review requests it files for a person. Additive: three new tables and their
-- policies. No existing row changes; nothing is deleted.
--
-- Who sees what:
--   settings  every full person of the company reads them; only the owner and the company
--             administrators change them, by their own request;
--   runs      the register; only the owner and the company administrators read it, and only the
--             service writes it (like koala_model_decisions);
--   requests  every full person of the company reads them, never guests or consultants; the
--             keeper files them as the person who turned it on, a person resolves them by their
--             own request; a proposed rule names an agent and follows the agent barrier.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_memory_keeper_settings (
  "spaceId" TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  -- Whose identity the keeper uses: the person who last turned it on.
  "actorUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS koala_memory_keeper_runs (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "actorUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('nightly', 'weekly')),
  -- The day in Rome the run belongs to: one run of each kind per space and day.
  "runDate" DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'finished', 'failed', 'stopped')),
  "exit" TEXT CHECK ("exit" IN ('goal', 'budget', 'no_progress')),
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 500),
  rounds INTEGER NOT NULL DEFAULT 0,
  "modelCalls" INTEGER NOT NULL DEFAULT 0,
  "modelProvider" TEXT,
  "modelId" TEXT,
  -- Paths, kinds and counts only: never the text of a sheet.
  looked JSONB NOT NULL DEFAULT '[]',
  fixed JSONB NOT NULL DEFAULT '[]',
  asked JSONB NOT NULL DEFAULT '[]',
  broken JSONB NOT NULL DEFAULT '[]',
  -- The Gateway's own rows for this run's model calls (koala_model_decisions.id).
  "gatewayDecisions" JSONB NOT NULL DEFAULT '[]',
  "startedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "finishedAt" TIMESTAMPTZ,
  UNIQUE ("spaceId", kind, "runDate")
);
CREATE INDEX IF NOT EXISTS koala_memory_keeper_runs_space_time
  ON koala_memory_keeper_runs ("spaceId", "startedAt" DESC);

CREATE TABLE IF NOT EXISTS koala_memory_keeper_requests (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "keeperRunId" TEXT REFERENCES koala_memory_keeper_runs(id) ON DELETE SET NULL ON UPDATE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('contradiction', 'stale', 'orphan', 'rule')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'kept', 'confirmed')),
  -- The same question about the same passages is filed once while it is open.
  fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64),
  -- The two sources: the sheet, its revision when asked and the exact passage.
  "firstPath" TEXT NOT NULL CHECK (length("firstPath") <= 1024),
  "firstRevision" TEXT,
  "firstQuote" TEXT,
  "secondPath" TEXT CHECK ("secondPath" IS NULL OR length("secondPath") <= 1024),
  "secondRevision" TEXT,
  "secondQuote" TEXT,
  question TEXT NOT NULL,
  -- A proposed rule for an agent that repeated a mistake: it waits for a person.
  "botId" TEXT REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "ruleKind" TEXT,
  situation TEXT,
  "proposedRule" TEXT,
  "checkId" TEXT,
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "resolvedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "resolvedAt" TIMESTAMPTZ,
  CHECK ((kind = 'rule') = ("botId" IS NOT NULL AND "proposedRule" IS NOT NULL AND situation IS NOT NULL)),
  CHECK ((kind = 'contradiction') <= ("secondPath" IS NOT NULL)),
  CHECK ((status = 'open') = ("resolvedAt" IS NULL)),
  CHECK ((status = 'confirmed') <= (kind = 'rule'))
);
CREATE UNIQUE INDEX IF NOT EXISTS koala_memory_keeper_requests_one_open
  ON koala_memory_keeper_requests ("spaceId", fingerprint) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS koala_memory_keeper_requests_space_open
  ON koala_memory_keeper_requests ("spaceId", "createdAt" DESC) WHERE status = 'open';

-- A request never loses its sources, and the answer is written once.
CREATE OR REPLACE FUNCTION koala_memory_keeper_request_fixed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.status <> 'open' THEN
    RAISE EXCEPTION 'Koala: una richiesta di revisione chiusa non cambia' USING ERRCODE = '42501';
  END IF;
  IF (NEW.id, NEW."spaceId", NEW.kind, NEW.fingerprint, NEW."firstPath", NEW."firstRevision",
      NEW."firstQuote", NEW."secondPath", NEW."secondRevision", NEW."secondQuote", NEW.question,
      NEW."botId", NEW."ruleKind", NEW.situation, NEW."proposedRule", NEW."createdByUserId",
      NEW."createdAt", NEW."keeperRunId")
     IS DISTINCT FROM
     (OLD.id, OLD."spaceId", OLD.kind, OLD.fingerprint, OLD."firstPath", OLD."firstRevision",
      OLD."firstQuote", OLD."secondPath", OLD."secondRevision", OLD."secondQuote", OLD.question,
      OLD."botId", OLD."ruleKind", OLD.situation, OLD."proposedRule", OLD."createdByUserId",
      OLD."createdAt", OLD."keeperRunId") THEN
    RAISE EXCEPTION 'Koala: le fonti di una richiesta di revisione non cambiano' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_memory_keeper_request_fixed ON koala_memory_keeper_requests;
CREATE TRIGGER koala_memory_keeper_request_fixed BEFORE UPDATE ON koala_memory_keeper_requests
  FOR EACH ROW EXECUTE FUNCTION koala_memory_keeper_request_fixed();

ALTER TABLE koala_memory_keeper_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_memory_keeper_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_memory_keeper_requests ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['koala_memory_keeper_settings', 'koala_memory_keeper_runs',
    'koala_memory_keeper_requests'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS koala_keeper_system ON %I', t);
    EXECUTE format('CREATE POLICY koala_keeper_system ON %I USING ((SELECT app_rls_bypass()))', t);
    EXECUTE format('DROP POLICY IF EXISTS koala_keeper_read ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS koala_keeper_insert ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS koala_keeper_update ON %I', t);
  END LOOP;
END $$;

CREATE POLICY koala_keeper_read ON koala_memory_keeper_settings FOR SELECT
  USING (koala_practice_insider("spaceId"));
CREATE POLICY koala_keeper_insert ON koala_memory_keeper_settings FOR INSERT
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY koala_keeper_update ON koala_memory_keeper_settings FOR UPDATE
  USING (koala_practice_space_manager("spaceId") AND koala_practice_person_request())
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));

-- The register is evidence: the owner and administrators read it, only the service writes it.
CREATE POLICY koala_keeper_read ON koala_memory_keeper_runs FOR SELECT
  USING (koala_practice_space_manager("spaceId"));
DROP POLICY IF EXISTS koala_keeper_write ON koala_memory_keeper_runs;
CREATE POLICY koala_keeper_write ON koala_memory_keeper_runs AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_keeper_change ON koala_memory_keeper_runs;
CREATE POLICY koala_keeper_change ON koala_memory_keeper_runs AS RESTRICTIVE FOR UPDATE
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_keeper_delete ON koala_memory_keeper_runs;
CREATE POLICY koala_keeper_delete ON koala_memory_keeper_runs AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

CREATE POLICY koala_keeper_read ON koala_memory_keeper_requests FOR SELECT
  USING (koala_practice_insider("spaceId"));
CREATE POLICY koala_keeper_insert ON koala_memory_keeper_requests FOR INSERT
  WITH CHECK (status = 'open' AND koala_practice_insider("spaceId")
    AND "createdByUserId" = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY koala_keeper_update ON koala_memory_keeper_requests FOR UPDATE
  USING (koala_practice_insider("spaceId") AND koala_practice_person_request())
  WITH CHECK (koala_practice_insider("spaceId") AND koala_practice_person_request()
    AND "resolvedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
-- Requests are never deleted, not even by the person who resolves them.
DROP POLICY IF EXISTS koala_keeper_delete ON koala_memory_keeper_requests;
CREATE POLICY koala_keeper_delete ON koala_memory_keeper_requests AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

-- A proposed rule names an agent: the agent barrier applies to it as to any other row.
SELECT public.koala_refresh_barriers(ARRAY['koala_memory_keeper_requests']);

REVOKE ALL ON FUNCTION koala_memory_keeper_request_fixed() FROM PUBLIC;
COMMIT;
