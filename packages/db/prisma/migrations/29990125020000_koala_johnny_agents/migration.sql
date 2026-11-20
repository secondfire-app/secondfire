-- Koala fork, Johnny (20/11/2026), third step: the agents call Johnny too. An agent of the company
-- passes a case of kind 'agent' with the call_johnny tool, in the name of the person whose turn it
-- is. Additive: one new table, two new columns, the kind check widened, functions and the row
-- trigger replaced. No existing row is changed.
--
-- * koala_support_people holds the accounts Johnny uses in a company (the bridge's account, and
--   whoever answers or writes as Johnny). It answers one question: did Johnny write this message?
-- * An agent never calls Johnny in answer to a message of Johnny, and at most once per chat every
--   10 minutes (any case of that chat counts, a person's «@Johnny» too).
BEGIN;

ALTER TABLE koala_support_requests DROP CONSTRAINT IF EXISTS koala_support_requests_kind_check;
ALTER TABLE koala_support_requests ADD CONSTRAINT koala_support_requests_kind_check
  CHECK (kind IN ('handoff','mention','agent'));
ALTER TABLE koala_support_requests ADD COLUMN IF NOT EXISTS "callerBotId" TEXT
  REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE;
-- The agent's name when it called: the case keeps it even if the agent is renamed or removed.
ALTER TABLE koala_support_requests ADD COLUMN IF NOT EXISTS "callerName" TEXT
  CHECK ("callerName" IS NULL OR char_length("callerName") <= 120);
CREATE INDEX IF NOT EXISTS koala_support_requests_chat_time
  ON koala_support_requests ("chatThreadId", "createdAt") WHERE "chatThreadId" IS NOT NULL;

CREATE TABLE IF NOT EXISTS koala_support_people (
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("spaceId", "userId")
);

-- Only an owner or administrator becomes Johnny, and only themselves.
CREATE OR REPLACE FUNCTION koala_support_person_row() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT public.app_rls_bypass() AND (NEW."userId" IS DISTINCT FROM NULLIF(current_setting('app.user_id', true), '')
      OR NOT public.koala_johnny_manager(NEW."spaceId")) THEN
    RAISE EXCEPTION 'koala johnny: only the owner and administrators act as Johnny, for themselves'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_support_person_row ON koala_support_people;
CREATE TRIGGER koala_support_person_row BEFORE INSERT OR UPDATE ON koala_support_people
  FOR EACH ROW EXECUTE FUNCTION koala_support_person_row();

ALTER TABLE koala_support_people ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_support_people_system ON koala_support_people;
CREATE POLICY koala_support_people_system ON koala_support_people USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_support_people_tenant ON koala_support_people;
CREATE POLICY koala_support_people_tenant ON koala_support_people
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
DROP POLICY IF EXISTS koala_support_people_manager ON koala_support_people;
CREATE POLICY koala_support_people_manager ON koala_support_people AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId"))
  WITH CHECK ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId"));
DROP POLICY IF EXISTS koala_support_people_delete ON koala_support_people;
CREATE POLICY koala_support_people_delete ON koala_support_people AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

-- Whether Johnny wrote this message of the company in the app context: an account Johnny uses
-- wrote it, or it is the answer to a case. Anyone of the company may ask, about one message.
CREATE OR REPLACE FUNCTION koala_johnny_wrote(target_message TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.messages m JOIN public.threads t ON t.id = m."threadId"
    WHERE m.id = target_message
      AND t."spaceId" = NULLIF(current_setting('app.space_id', true), '')
      AND (EXISTS (SELECT 1 FROM public.koala_support_people p
            WHERE p."spaceId" = t."spaceId" AND p."userId" = m."authorUserId")
        OR EXISTS (SELECT 1 FROM public.koala_support_requests r
            WHERE r."spaceId" = t."spaceId" AND r."replyMessageRef" = m.id)))
$$;

-- How long an agent waits before calling Johnny again from the same chat.
CREATE OR REPLACE FUNCTION koala_support_chat_window() RETURNS INTERVAL
LANGUAGE sql IMMUTABLE AS $$ SELECT interval '10 minutes' $$;

CREATE OR REPLACE FUNCTION koala_support_request_row() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  limits RECORD;
  bypass BOOLEAN := public.app_rls_bypass();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'open' OR NEW.reply IS NOT NULL OR NEW."repliedByUserId" IS NOT NULL THEN
      RAISE EXCEPTION 'koala johnny: a new case starts open' USING ERRCODE = '23514';
    END IF;
    IF NOT bypass AND NEW."requestedByUserId" IS DISTINCT FROM NULLIF(current_setting('app.user_id', true), '') THEN
      RAISE EXCEPTION 'koala johnny: a case is passed by a person for themselves' USING ERRCODE = '42501';
    END IF;
    IF NOT bypass AND NOT (CASE WHEN NEW.kind IN ('mention','agent') THEN public.koala_johnny_may_call(NEW."spaceId")
        ELSE public.koala_johnny_manager(NEW."spaceId") END) THEN
      RAISE EXCEPTION 'koala johnny: only the owner and administrators pass a case, for themselves'
        USING ERRCODE = '42501';
    END IF;
    IF NEW."agentBotId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.koala_support_agents a
        WHERE a."botId" = NEW."agentBotId" AND a."spaceId" = NEW."spaceId") THEN
      RAISE EXCEPTION 'koala johnny: the agent is not Johnny of this company' USING ERRCODE = '23514';
    END IF;
    IF NEW."chatThreadId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.threads t
        WHERE t.id = NEW."chatThreadId" AND t."spaceId" = NEW."spaceId") THEN
      RAISE EXCEPTION 'koala johnny: the chat is not of this company' USING ERRCODE = '23514';
    END IF;
    NEW."callerName" := NULL;
    IF NEW.kind = 'agent' THEN
      IF NEW."callerBotId" IS NULL OR NEW."chatThreadId" IS NULL THEN
        RAISE EXCEPTION 'koala johnny: an agent calls from its chat' USING ERRCODE = '23514';
      END IF;
      SELECT left(b.name, 120) INTO NEW."callerName" FROM public.bots b
        WHERE b.id = NEW."callerBotId" AND b."spaceId" = NEW."spaceId" AND b."archivedAt" IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'koala johnny: the agent is not of this company' USING ERRCODE = '23514';
      END IF;
      -- Never in answer to Johnny: an agent and Johnny do not call each other in a loop.
      IF NEW."sourceMessageRef" IS NOT NULL AND (EXISTS (SELECT 1 FROM public.messages m
            JOIN public.koala_support_people p ON p."userId" = m."authorUserId" AND p."spaceId" = NEW."spaceId"
            WHERE m.id = NEW."sourceMessageRef")
          OR EXISTS (SELECT 1 FROM public.koala_support_requests r
            WHERE r."spaceId" = NEW."spaceId" AND r."replyMessageRef" = NEW."sourceMessageRef")) THEN
        RAISE EXCEPTION 'koala johnny: an agent never calls Johnny in answer to Johnny'
          USING ERRCODE = '42501';
      END IF;
    ELSIF NEW."callerBotId" IS NOT NULL THEN
      RAISE EXCEPTION 'koala johnny: only an agent case names a calling agent' USING ERRCODE = '23514';
    END IF;
    -- One case at a time per company while counting, so two at once cannot both pass the limit.
    PERFORM pg_advisory_xact_lock(hashtext('koala_support_requests'), hashtext(NEW."spaceId"));
    IF NEW.kind = 'agent' AND EXISTS (SELECT 1 FROM public.koala_support_requests r
        WHERE r."chatThreadId" = NEW."chatThreadId"
          AND r."createdAt" > CURRENT_TIMESTAMP - public.koala_support_chat_window()) THEN
      RAISE EXCEPTION 'koala johnny: one call per chat every 10 minutes' USING ERRCODE = '53400';
    END IF;
    limits := public.koala_support_request_limits();
    IF (SELECT count(*) FROM public.koala_support_requests r WHERE r."spaceId" = NEW."spaceId"
        AND r."requestedByUserId" IS NOT DISTINCT FROM NEW."requestedByUserId"
        AND r."createdAt" > CURRENT_TIMESTAMP - interval '1 hour') >= limits.per_person
      OR (SELECT count(*) FROM public.koala_support_requests r WHERE r."spaceId" = NEW."spaceId"
        AND r."createdAt" > CURRENT_TIMESTAMP - interval '1 hour') >= limits.per_company THEN
      RAISE EXCEPTION 'koala johnny: hand-off limit reached for this hour' USING ERRCODE = '53400';
    END IF;
    NEW."createdAt" := CURRENT_TIMESTAMP;
    NEW."closedAt" := NULL;
    RETURN NEW;
  END IF;
  -- Closing is the only change: the case itself stays as it was passed.
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW."spaceId" IS DISTINCT FROM OLD."spaceId"
      OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW."agentBotId" IS DISTINCT FROM OLD."agentBotId"
      OR NEW."chatThreadId" IS DISTINCT FROM OLD."chatThreadId"
      OR NEW."chatBotId" IS DISTINCT FROM OLD."chatBotId"
      OR NEW."chatGroupId" IS DISTINCT FROM OLD."chatGroupId"
      OR NEW."callerBotId" IS DISTINCT FROM OLD."callerBotId"
      OR NEW."callerName" IS DISTINCT FROM OLD."callerName"
      OR NEW."sourceRunRef" IS DISTINCT FROM OLD."sourceRunRef"
      OR NEW."sourceMessageRef" IS DISTINCT FROM OLD."sourceMessageRef"
      OR NEW."requestedByUserId" IS DISTINCT FROM OLD."requestedByUserId"
      OR NEW.summary IS DISTINCT FROM OLD.summary OR NEW.checked IS DISTINCT FROM OLD.checked
      OR NEW."turnRunRef" IS DISTINCT FROM OLD."turnRunRef" OR NEW."turnAt" IS DISTINCT FROM OLD."turnAt"
      OR NEW."turnError" IS DISTINCT FROM OLD."turnError" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'koala johnny: a passed case does not change' USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'koala johnny: the case is already closed' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'closed' AND NOT bypass
      AND NEW."repliedByUserId" IS DISTINCT FROM NULLIF(current_setting('app.user_id', true), '') THEN
    RAISE EXCEPTION 'koala johnny: a case is closed by who answers it' USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'closed' THEN NEW."closedAt" := CURRENT_TIMESTAMP; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION koala_support_request_row() FROM PUBLIC;

-- An agent case is written by a person of the company, for themselves, like a mention.
DROP POLICY IF EXISTS koala_support_requests_insert ON koala_support_requests;
CREATE POLICY koala_support_requests_insert ON koala_support_requests AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId")
    OR (kind IN ('mention','agent') AND koala_johnny_may_call("spaceId")));

REVOKE ALL ON FUNCTION koala_support_person_row(), koala_johnny_wrote(TEXT),
  koala_support_chat_window() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_johnny_wrote(TEXT), koala_support_chat_window() TO rakazo_app;
GRANT SELECT, INSERT ON koala_support_people TO rakazo_app;

COMMIT;
