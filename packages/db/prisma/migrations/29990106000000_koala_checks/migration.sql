-- Koala fork: corrections kept as checks a person reruns by hand. Additive and safe to replay;
-- no upstream table gains a column or an index.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_checks (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "botId" TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  situation TEXT NOT NULL CHECK (char_length(btrim(situation)) BETWEEN 1 AND 2000),
  "expectedRule" TEXT NOT NULL CHECK (char_length(btrim("expectedRule")) BETWEEN 1 AND 1000),
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  -- Kept so the list still names who said it after that account goes.
  "createdByName" TEXT NOT NULL DEFAULT '',
  -- Plain reference: deleting the message never touches or blocks the check.
  "sourceMessageId" TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  -- Bumped when the situation or the rule changes, so older results stop counting.
  revision INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS koala_checks_bot_idx ON koala_checks("spaceId", "botId", "createdAt");
CREATE INDEX IF NOT EXISTS koala_checks_bot_fk_idx ON koala_checks("botId");
CREATE INDEX IF NOT EXISTS koala_checks_creator_idx ON koala_checks("createdByUserId");

CREATE TABLE IF NOT EXISTS koala_check_results (
  id TEXT PRIMARY KEY,
  "checkId" TEXT NOT NULL REFERENCES koala_checks(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "botId" TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "checkRevision" INTEGER NOT NULL,
  "launchedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "launchedByName" TEXT NOT NULL DEFAULT '',
  "seriesId" TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done')),
  verdict TEXT CHECK (verdict IN ('passed', 'failed', 'error')),
  reason TEXT CHECK (char_length(reason) <= 500),
  response TEXT CHECK (char_length(response) <= 8000),
  "modelProvider" TEXT,
  "modelId" TEXT,
  "thinkingLevel" TEXT,
  "promptVersion" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT koala_check_results_done_check CHECK ((status = 'done') = (verdict IS NOT NULL))
);
-- One try at a time per check text: a second request finds the one already waiting or running.
CREATE UNIQUE INDEX IF NOT EXISTS koala_check_results_open_key
  ON koala_check_results("checkId", "checkRevision") WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS koala_check_results_check_idx
  ON koala_check_results("checkId", "createdAt");
CREATE INDEX IF NOT EXISTS koala_check_results_bot_idx
  ON koala_check_results("spaceId", "botId", status);
CREATE INDEX IF NOT EXISTS koala_check_results_bot_fk_idx ON koala_check_results("botId");
CREATE INDEX IF NOT EXISTS koala_check_results_launcher_idx
  ON koala_check_results("launchedByUserId", "createdAt");
CREATE INDEX IF NOT EXISTS koala_check_results_series_idx
  ON koala_check_results("seriesId", position) WHERE "seriesId" IS NOT NULL;

ALTER TABLE koala_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_check_results ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_checks' AND policyname = 'koala_checks_tenant') THEN
    CREATE POLICY koala_checks_tenant ON koala_checks
      USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_checks' AND policyname = 'koala_checks_system') THEN
    CREATE POLICY koala_checks_system ON koala_checks USING ((SELECT app_rls_bypass()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_check_results' AND policyname = 'koala_check_results_tenant') THEN
    CREATE POLICY koala_check_results_tenant ON koala_check_results
      USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_check_results' AND policyname = 'koala_check_results_system') THEN
    CREATE POLICY koala_check_results_system ON koala_check_results USING ((SELECT app_rls_bypass()));
  END IF;
END $$;

-- A result always belongs to its check's space and agent, whoever writes it.
CREATE OR REPLACE FUNCTION koala_check_results_same_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM koala_checks c
    WHERE c.id = NEW."checkId" AND c."spaceId" = NEW."spaceId" AND c."botId" = NEW."botId"
  ) THEN
    RAISE EXCEPTION 'koala check result outside its check' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_check_results_same_check ON koala_check_results;
CREATE TRIGGER koala_check_results_same_check BEFORE INSERT OR UPDATE OF "checkId", "spaceId", "botId"
  ON koala_check_results FOR EACH ROW EXECUTE FUNCTION koala_check_results_same_check();

-- A check always belongs to its agent's space.
CREATE OR REPLACE FUNCTION koala_checks_same_space() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM bots b WHERE b.id = NEW."botId" AND b."spaceId" = NEW."spaceId") THEN
    RAISE EXCEPTION 'koala check outside its agent space' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_checks_same_space ON koala_checks;
CREATE TRIGGER koala_checks_same_space BEFORE INSERT OR UPDATE OF "botId", "spaceId"
  ON koala_checks FOR EACH ROW EXECUTE FUNCTION koala_checks_same_space();

COMMIT;
