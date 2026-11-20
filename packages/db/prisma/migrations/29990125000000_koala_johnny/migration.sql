-- Koala fork, Johnny (20/11/2026): the support agent of a company and the hand-off to the
-- project's direction ("regia"). Additive: two new tables, functions, triggers and policies.
-- No existing row is changed.
--
-- * koala_support_agents marks an agent of the company as Johnny. Only the owner and the company
--   administrators see it: no access grant may make it visible to anyone else (trigger below), and
--   without a grant every other member gets "hidden" from koala_effective_bot_access_rows.
-- * Johnny's diagnosis reads go through the koala_johnny_* functions: SECURITY INVOKER, so the
--   row barriers of runs, bots, computers and koala_model_decisions still apply, plus an explicit
--   owner/administrator check of the person in the app context. They read, never write.
-- * koala_support_requests holds the cases passed to the direction, written only by an owner or
--   administrator for themselves, a limited number per hour, announced on the realtime fanout.
BEGIN;

-- Owner or company administrator of the company in the app context (or of `target_space`, which
-- koala_company_role only answers for the app context's own company).
CREATE OR REPLACE FUNCTION koala_johnny_manager(target_space TEXT DEFAULT NULL) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(public.koala_company_role(
    COALESCE(target_space, NULLIF(current_setting('app.space_id', true), ''))) IN ('owner','companyAdmin'), false)
$$;

CREATE TABLE IF NOT EXISTS koala_support_agents (
  "botId" TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS koala_support_agents_space ON koala_support_agents ("spaceId");

-- Johnny is an agent of the same company, not archived, and nobody but the owner and the
-- administrators may already see it.
CREATE OR REPLACE FUNCTION koala_support_agent_row() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."botId" IS DISTINCT FROM OLD."botId"
      OR NEW."spaceId" IS DISTINCT FROM OLD."spaceId") THEN
    RAISE EXCEPTION 'koala johnny: owner columns are fixed' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bots b WHERE b.id = NEW."botId"
      AND b."spaceId" = NEW."spaceId" AND b."archivedAt" IS NULL) THEN
    RAISE EXCEPTION 'koala johnny: the agent is not of this company' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.koala_access_grants g
      WHERE g."botId" = NEW."botId" AND g.level <> 'hidden') THEN
    RAISE EXCEPTION 'koala johnny: only the owner and administrators may see Johnny'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_support_agent_row ON koala_support_agents;
CREATE TRIGGER koala_support_agent_row BEFORE INSERT OR UPDATE ON koala_support_agents
  FOR EACH ROW EXECUTE FUNCTION koala_support_agent_row();

-- No grant makes Johnny visible to a member, a team or everyone: for them it does not exist.
CREATE OR REPLACE FUNCTION koala_support_agent_grant() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.level <> 'hidden' AND EXISTS (SELECT 1 FROM public.koala_support_agents a
      WHERE a."botId" = NEW."botId") THEN
    RAISE EXCEPTION 'koala johnny: only the owner and administrators may see Johnny'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_support_agent_grant ON koala_access_grants;
CREATE TRIGGER koala_support_agent_grant BEFORE INSERT OR UPDATE ON koala_access_grants
  FOR EACH ROW EXECUTE FUNCTION koala_support_agent_grant();

ALTER TABLE koala_support_agents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_support_agents_system ON koala_support_agents;
CREATE POLICY koala_support_agents_system ON koala_support_agents USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_support_agents_tenant ON koala_support_agents;
CREATE POLICY koala_support_agents_tenant ON koala_support_agents
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
DROP POLICY IF EXISTS koala_support_agents_manager ON koala_support_agents;
CREATE POLICY koala_support_agents_manager ON koala_support_agents AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId"))
  WITH CHECK ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId"));
-- The table names an agent: the agent barrier applies to it like to any other.
SELECT public.koala_refresh_barriers(ARRAY['koala_support_agents']);

-- Johnny of this company in the app context, for the person in the app context.
CREATE OR REPLACE FUNCTION koala_johnny_is_agent(target_bot TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.koala_support_agents a
    JOIN public.bots b ON b.id = a."botId" AND b."spaceId" = a."spaceId" AND b."archivedAt" IS NULL
    WHERE a."botId" = target_bot AND a."spaceId" = NULLIF(current_setting('app.space_id', true), ''))
$$;
CREATE OR REPLACE FUNCTION koala_johnny_may_use(target_bot TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_johnny_is_agent(target_bot) AND public.koala_johnny_manager()
$$;
-- The Johnny agents of this company, for owner and administrators only.
CREATE OR REPLACE FUNCTION koala_johnny_agents() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT a."botId" FROM public.koala_support_agents a
    JOIN public.bots b ON b.id = a."botId" AND b."spaceId" = a."spaceId" AND b."archivedAt" IS NULL
  WHERE a."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    AND public.koala_johnny_manager()
$$;

-- Diagnosis reads. SECURITY INVOKER: every row barrier of the tables still applies.
CREATE OR REPLACE FUNCTION koala_johnny_turn_errors(max_rows INT DEFAULT 10, target_run TEXT DEFAULT NULL,
  target_thread TEXT DEFAULT NULL)
RETURNS TABLE ("runId" TEXT, "botId" TEXT, "agentName" TEXT, status TEXT, "trigger" TEXT,
  error TEXT, "createdAt" TIMESTAMP(3), "completedAt" TIMESTAMP(3), "threadId" TEXT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT r.id, r."botId", b.name, r.status, r.trigger, left(r.error, 600), r."createdAt",
    r."completedAt", r."threadId"
  FROM public.runs r JOIN public.bots b ON b.id = r."botId"
  WHERE public.koala_johnny_manager()
    AND r."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    AND (CASE WHEN target_run IS NULL THEN r.status = 'failed' OR r.error IS NOT NULL
      ELSE r.id = target_run END)
    AND (target_thread IS NULL OR r."threadId" = target_thread)
  ORDER BY r."createdAt" DESC
  LIMIT LEAST(GREATEST(COALESCE(max_rows, 10), 1), 20)
$$;

-- Gateway decisions: what was asked, where it was allowed to go and how it ended. The table holds
-- no content; providers and models stay out of what Johnny reads.
CREATE OR REPLACE FUNCTION koala_johnny_model_decisions(max_rows INT DEFAULT 10, target_run TEXT DEFAULT NULL)
RETURNS TABLE ("createdAt" TIMESTAMPTZ, "botId" TEXT, purpose TEXT, "toolName" TEXT,
  "dataClass" TEXT, destination TEXT, outcome TEXT, reason TEXT, "durationMs" BIGINT,
  "excludedCount" INT, "usedRequested" BOOLEAN)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH turn AS (
    SELECT r."botId", r."createdAt" AT TIME ZONE 'UTC' - interval '1 minute' AS since,
      COALESCE(r."completedAt", r."updatedAt") AT TIME ZONE 'UTC' + interval '1 minute' AS until
    FROM public.runs r
    WHERE target_run IS NOT NULL AND r.id = target_run
      AND r."spaceId" = NULLIF(current_setting('app.space_id', true), '')
  )
  SELECT d."createdAt", d."botId", d.purpose, d."toolName", d."dataClass", d.destination,
    d.outcome, left(d.reason, 300), d."durationMs", jsonb_array_length(d.excluded),
    d."usedProvider" IS NOT DISTINCT FROM d."requestedProvider"
      AND d."usedModel" IS NOT DISTINCT FROM d."requestedModel"
  FROM public.koala_model_decisions d
  WHERE public.koala_johnny_manager()
    AND d."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    AND (target_run IS NULL OR EXISTS (SELECT 1 FROM turn t WHERE t."botId" = d."botId"
      AND d."createdAt" BETWEEN t.since AND t.until))
  ORDER BY d."createdAt" DESC
  LIMIT LEAST(GREATEST(COALESCE(max_rows, 10), 1), 30)
$$;

CREATE OR REPLACE FUNCTION koala_johnny_computers()
RETURNS TABLE ("botId" TEXT, "agentName" TEXT, kind TEXT, state TEXT,
  "runningSince" TIMESTAMP(3), "updatedAt" TIMESTAMP(3), "diskUsedBytes" BIGINT, "diskFreeBytes" BIGINT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT b.id, b.name, c.kind, c.state, c."runningSince", c."updatedAt", c."diskUsedBytes",
    c."diskFreeBytes"
  FROM public.bots b LEFT JOIN public.computers c ON c.id = b."computerId"
  WHERE public.koala_johnny_manager()
    AND b."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    AND b."archivedAt" IS NULL
  ORDER BY b.name
  LIMIT 50
$$;

-- Work of this company waiting longer than it should, for the health check.
CREATE OR REPLACE FUNCTION koala_johnny_queue()
RETURNS TABLE ("queuedLate" BIGINT, "leaseExpired" BIGINT, "failedLastHour" BIGINT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT
    count(*) FILTER (WHERE r.status = 'queued' AND (r."wakeAt" IS NULL OR r."wakeAt" < now() AT TIME ZONE 'UTC')
      AND r."createdAt" < now() AT TIME ZONE 'UTC' - interval '2 minutes'),
    count(*) FILTER (WHERE r.status IN ('leased','running') AND r."leaseExpiresAt" < now() AT TIME ZONE 'UTC'),
    count(*) FILTER (WHERE r.status = 'failed' AND r."updatedAt" > now() AT TIME ZONE 'UTC' - interval '1 hour')
  FROM public.runs r
  WHERE public.koala_johnny_manager()
    AND r."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    AND r.status IN ('queued','leased','running','failed')
$$;

-- Cases passed to the direction. Column names deliberately avoid the generic chat/agent reference
-- names: the row is readable by every owner and administrator of the company, which is the point
-- of a hand-off, and the policies below say so explicitly.
CREATE TABLE IF NOT EXISTS koala_support_requests (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('handoff','mention')),
  "agentBotId" TEXT REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "chatThreadId" TEXT REFERENCES threads(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "chatBotId" TEXT REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "chatGroupId" TEXT REFERENCES chat_groups(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "sourceRunRef" TEXT,
  "sourceMessageRef" TEXT,
  "requestedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  summary TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 600),
  checked TEXT NOT NULL DEFAULT '' CHECK (char_length(checked) <= 1500),
  "turnRunRef" TEXT CHECK ("turnRunRef" IS NULL OR char_length("turnRunRef") <= 64),
  "turnAt" TIMESTAMP(3),
  "turnError" TEXT CHECK ("turnError" IS NULL OR char_length("turnError") <= 1000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  reply TEXT CHECK (reply IS NULL OR char_length(reply) <= 4000),
  "repliedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "replyMessageRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  CHECK ((status = 'open') = ("closedAt" IS NULL))
);
CREATE INDEX IF NOT EXISTS koala_support_requests_space_time
  ON koala_support_requests ("spaceId", "createdAt");
CREATE INDEX IF NOT EXISTS koala_support_requests_open
  ON koala_support_requests ("spaceId", "createdAt") WHERE status = 'open';
-- One case per message of a person.
CREATE UNIQUE INDEX IF NOT EXISTS koala_support_requests_one_per_message
  ON koala_support_requests ("sourceMessageRef") WHERE "sourceMessageRef" IS NOT NULL;

-- How many cases one person, and one company, may pass in an hour.
CREATE OR REPLACE FUNCTION koala_support_request_limits(OUT per_person INT, OUT per_company INT)
LANGUAGE sql IMMUTABLE AS $$ SELECT 5, 12 $$;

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
    IF NOT bypass AND (NEW."requestedByUserId" IS DISTINCT FROM NULLIF(current_setting('app.user_id', true), '')
        OR NOT public.koala_johnny_manager(NEW."spaceId")) THEN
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
    -- One case at a time per company while counting, so two at once cannot both pass the limit.
    PERFORM pg_advisory_xact_lock(hashtext('koala_support_requests'), hashtext(NEW."spaceId"));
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
DROP TRIGGER IF EXISTS koala_support_request_row ON koala_support_requests;
CREATE TRIGGER koala_support_request_row BEFORE INSERT OR UPDATE ON koala_support_requests
  FOR EACH ROW EXECUTE FUNCTION koala_support_request_row();

-- The bridge of the direction listens on this topic; the payload is only the case's id.
CREATE OR REPLACE FUNCTION koala_support_request_changed() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM pg_notify('rakazo_events',
    json_build_object('topic', 'koala-support:' || NEW."spaceId", 'payload', NEW.id)::text);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_support_request_changed ON koala_support_requests;
CREATE TRIGGER koala_support_request_changed AFTER INSERT OR UPDATE ON koala_support_requests
  FOR EACH ROW EXECUTE FUNCTION koala_support_request_changed();

ALTER TABLE koala_support_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_support_requests_system ON koala_support_requests;
CREATE POLICY koala_support_requests_system ON koala_support_requests USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_support_requests_tenant ON koala_support_requests;
CREATE POLICY koala_support_requests_tenant ON koala_support_requests
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''))
  WITH CHECK ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
DROP POLICY IF EXISTS koala_support_requests_manager ON koala_support_requests;
CREATE POLICY koala_support_requests_manager ON koala_support_requests AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId"))
  WITH CHECK ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId"));
DROP POLICY IF EXISTS koala_support_requests_delete ON koala_support_requests;
CREATE POLICY koala_support_requests_delete ON koala_support_requests AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

REVOKE ALL ON FUNCTION koala_johnny_manager(TEXT), koala_johnny_is_agent(TEXT),
  koala_johnny_may_use(TEXT), koala_johnny_agents(), koala_johnny_turn_errors(INT, TEXT, TEXT),
  koala_johnny_model_decisions(INT, TEXT), koala_johnny_computers(), koala_johnny_queue(),
  koala_support_agent_row(), koala_support_agent_grant(), koala_support_request_row(),
  koala_support_request_changed()
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_johnny_manager(TEXT), koala_johnny_is_agent(TEXT),
  koala_johnny_may_use(TEXT), koala_johnny_agents(), koala_johnny_turn_errors(INT, TEXT, TEXT),
  koala_johnny_model_decisions(INT, TEXT), koala_johnny_computers(), koala_johnny_queue()
  TO rakazo_app;
GRANT SELECT, INSERT, UPDATE ON koala_support_agents, koala_support_requests TO rakazo_app;

COMMIT;
