-- Koala fork, Johnny revisore (21/11/2026), experimental: «Johnny legge le chat per trovare
-- errori». One switch per space, off by default; with it on, Johnny's account reads the space's
-- chats in read only through its own koalaJohnny/* procedures, and the direction's bridge asks
-- once a day for the turns of the last 24 hours that show a sign of a problem; an administrator
-- (the button in Labs) or a person («@Johnny controlla le chat») may ask for a check now, at most
-- once every 15 minutes per space. Additive: three new tables and their policies. No existing row changes; nothing is deleted. A space without a row is off.
--
-- Who sees what:
-- - the switch: every full person of the company reads it (the API shows the line in every chat
--   to every member, reading it as the system); only the owner and the company administrators
--   change it, by their own request. When it turns on the database stamps the moment itself, so
--   nobody can move the start of the review back in time.
-- - the checks (when, asked by whom, in progress, done or failed): every full person of the
--   company reads them; only the API writes them, as the system, after its checks.
-- - the turns already reported to the direction: the system only. No person, administrators included,
--   reads them through a policy: only the API's reviewer procedures, after their checks.
-- No chat text is stored here: a case keeps ids and the codes of its signals.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_johnny_review_settings (
  "spaceId" TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  "enabledAt" TIMESTAMPTZ,
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION koala_johnny_review_stamp() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.enabled AND (TG_OP = 'INSERT' OR NOT OLD.enabled) THEN
    NEW."enabledAt" := clock_timestamp();
  ELSIF NEW.enabled THEN
    NEW."enabledAt" := OLD."enabledAt";
  ELSE
    NEW."enabledAt" := NULL;
  END IF;
  NEW."updatedAt" := clock_timestamp();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS koala_johnny_review_stamp ON koala_johnny_review_settings;
CREATE TRIGGER koala_johnny_review_stamp BEFORE INSERT OR UPDATE ON koala_johnny_review_settings
  FOR EACH ROW EXECUTE FUNCTION koala_johnny_review_stamp();

ALTER TABLE koala_johnny_review_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_johnny_review_system ON koala_johnny_review_settings;
CREATE POLICY koala_johnny_review_system ON koala_johnny_review_settings
  USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_johnny_review_read ON koala_johnny_review_settings;
CREATE POLICY koala_johnny_review_read ON koala_johnny_review_settings FOR SELECT
  USING (koala_practice_insider("spaceId"));
DROP POLICY IF EXISTS koala_johnny_review_insert ON koala_johnny_review_settings;
CREATE POLICY koala_johnny_review_insert ON koala_johnny_review_settings FOR INSERT
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_johnny_review_update ON koala_johnny_review_settings;
CREATE POLICY koala_johnny_review_update ON koala_johnny_review_settings FOR UPDATE
  USING (koala_practice_space_manager("spaceId") AND koala_practice_person_request())
  WITH CHECK (koala_practice_space_manager("spaceId") AND koala_practice_person_request()
    AND "updatedByUserId" = NULLIF(current_setting('app.user_id', true), ''));

-- One row per turn of a daily report (or per unanswered message without a turn): once handed to
-- the direction, the turn is never reported again. Ids and signal codes only: the chat's words
-- stay in the chat, and the API reads them again for each report.
CREATE TABLE IF NOT EXISTS koala_johnny_reviews (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "turnKey" TEXT NOT NULL CHECK (char_length("turnKey") BETWEEN 1 AND 80),
  -- Named like the references of koala_support_requests: ids only, read by the system alone, so
  -- the chat and access barriers that key on runId, messageId and threadId do not apply.
  "turnRunId" TEXT,
  "turnMessageId" TEXT,
  "chatThreadId" TEXT,
  signals TEXT[] NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "deliveredAt" TIMESTAMPTZ,
  UNIQUE ("spaceId", "turnKey")
);
CREATE INDEX IF NOT EXISTS koala_johnny_reviews_pending_idx
  ON koala_johnny_reviews ("spaceId", "createdAt") WHERE "deliveredAt" IS NULL;
ALTER TABLE koala_johnny_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_johnny_review_system ON koala_johnny_reviews;
CREATE POLICY koala_johnny_review_system ON koala_johnny_reviews
  USING ((SELECT app_rls_bypass()));

-- Every check of the space: the daily one, the one asked from the app or the chat, the direction's
-- own. A check asked now is announced to the bridge on the topic it already follows for cases.
CREATE TABLE IF NOT EXISTS koala_johnny_review_checks (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('button', 'mention', 'daily', 'script')),
  -- Kept after the person leaves, like Message.authorUserId.
  "requestedByUserId" TEXT,
  status TEXT NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'running', 'done', 'failed')),
  "requestedAt" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  "startedAt" TIMESTAMPTZ,
  "finishedAt" TIMESTAMPTZ,
  "coveredFrom" TIMESTAMPTZ,
  "coveredTo" TIMESTAMPTZ,
  chats INTEGER,
  turns INTEGER
);
CREATE INDEX IF NOT EXISTS koala_johnny_review_checks_space_idx
  ON koala_johnny_review_checks ("spaceId", "requestedAt" DESC);
ALTER TABLE koala_johnny_review_checks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_johnny_review_system ON koala_johnny_review_checks;
CREATE POLICY koala_johnny_review_system ON koala_johnny_review_checks
  USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_johnny_review_read ON koala_johnny_review_checks;
CREATE POLICY koala_johnny_review_read ON koala_johnny_review_checks FOR SELECT
  USING (koala_practice_insider("spaceId"));

CREATE OR REPLACE FUNCTION koala_johnny_review_check_asked() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.source IN ('button', 'mention') THEN
    PERFORM pg_notify('rakazo_events',
      json_build_object('topic', 'koala-support:' || NEW."spaceId", 'payload', 'review:' || NEW.id)::text);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_johnny_review_check_asked ON koala_johnny_review_checks;
CREATE TRIGGER koala_johnny_review_check_asked AFTER INSERT ON koala_johnny_review_checks
  FOR EACH ROW EXECUTE FUNCTION koala_johnny_review_check_asked();

COMMIT;
