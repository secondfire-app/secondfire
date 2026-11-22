-- Koala fork, «Johnny segue questa chat» (22/11/2026), asked by the owner: he and Jack talk with
-- Johnny (the direction) inside Koala, without writing «@Johnny» every time. In a shared chat
-- where Johnny is among the people, whoever opened the chat or an administrator turns on «Johnny
-- segue questa chat»: every message of a person there reaches the direction as a case.
-- Additive: one new table, the kind check widened with 'follow', the row trigger replaced with
-- the same rules plus the new kind. No existing row changes; nothing is deleted.
-- Reversible: dropping the table and narrowing the check turns it off (open 'follow' cases
-- would have to be closed first).
--
-- Who sees what:
-- - koala_johnny_follows: the system only. The API reads and writes it after its own checks
--   (who may read the chat sees the line; who opened it or an administrator changes it).
-- - a case of kind 'follow' is passed like a mention: by a person of the company, for
--   themselves, and only for a chat that is followed. Reading, answering and closing stay with
--   the owner and the administrators, as for every case.
-- Limits: follow cases have their own hourly limit per person (120) and do not use up the 10 an
-- hour of «@Johnny»; the agents' «one call per chat every 10 minutes» is unchanged.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_johnny_follows (
  "threadId" TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "enabledByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS koala_johnny_follows_space_idx ON koala_johnny_follows ("spaceId");
ALTER TABLE koala_johnny_follows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_johnny_follows_system ON koala_johnny_follows;
CREATE POLICY koala_johnny_follows_system ON koala_johnny_follows USING ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, DELETE ON koala_johnny_follows TO rakazo_app;
-- The table names a chat: the restrictive barriers of chats and agents apply to it too.
SELECT public.koala_refresh_barriers(ARRAY['koala_johnny_follows']);

CREATE OR REPLACE FUNCTION koala_johnny_follow_limit() RETURNS INT
LANGUAGE sql IMMUTABLE AS $$ SELECT 120 $$;

ALTER TABLE koala_support_requests DROP CONSTRAINT IF EXISTS koala_support_requests_kind_check;
ALTER TABLE koala_support_requests ADD CONSTRAINT koala_support_requests_kind_check
  CHECK (kind IN ('handoff','mention','agent','follow'));

DROP POLICY IF EXISTS koala_support_requests_insert ON koala_support_requests;
CREATE POLICY koala_support_requests_insert ON koala_support_requests AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId")
    OR (kind IN ('mention','agent','follow') AND koala_johnny_may_call("spaceId")));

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
    IF NOT bypass AND NOT (CASE WHEN NEW.kind IN ('mention','agent','follow') THEN public.koala_johnny_may_call(NEW."spaceId")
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
    -- A message of a person in a chat Johnny follows: the chat must be followed now.
    IF NEW.kind = 'follow' AND NOT EXISTS (SELECT 1 FROM public.koala_johnny_follows f
        WHERE f."threadId" = NEW."chatThreadId" AND f."spaceId" = NEW."spaceId") THEN
      RAISE EXCEPTION 'koala johnny: Johnny does not follow this chat' USING ERRCODE = '23514';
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
    IF NEW.kind = 'follow' THEN
      -- A conversation in a followed chat is many messages: its own, wider limit per person.
      IF (SELECT count(*) FROM public.koala_support_requests r WHERE r."spaceId" = NEW."spaceId"
          AND r.kind = 'follow'
          AND r."requestedByUserId" IS NOT DISTINCT FROM NEW."requestedByUserId"
          AND r."createdAt" > CURRENT_TIMESTAMP - interval '1 hour') >= public.koala_johnny_follow_limit() THEN
        RAISE EXCEPTION 'koala johnny: hand-off limit reached for this hour' USING ERRCODE = '53400';
      END IF;
    ELSIF (SELECT count(*) FROM public.koala_support_requests r WHERE r."spaceId" = NEW."spaceId"
        AND r.kind <> 'follow'
        AND r."requestedByUserId" IS NOT DISTINCT FROM NEW."requestedByUserId"
        AND r."createdAt" > CURRENT_TIMESTAMP - interval '1 hour') >= limits.per_person
      OR (SELECT count(*) FROM public.koala_support_requests r WHERE r."spaceId" = NEW."spaceId"
        AND r.kind <> 'follow'
        AND r."createdAt" > CURRENT_TIMESTAMP - interval '1 hour') >= limits.per_company THEN
      RAISE EXCEPTION 'koala johnny: hand-off limit reached for this hour' USING ERRCODE = '53400';
    END IF;
    NEW."createdAt" := CURRENT_TIMESTAMP;
    NEW."closedAt" := NULL;
    RETURN NEW;
  END IF;
  -- A deleted agent, chat, group or person clears its reference (ON DELETE SET NULL), on an open
  -- or a closed case: allowed as long as nothing else of the case changes.
  IF NEW.id IS NOT DISTINCT FROM OLD.id
      AND NEW."spaceId" IS NOT DISTINCT FROM OLD."spaceId"
      AND NEW.kind IS NOT DISTINCT FROM OLD.kind
      AND NEW."callerName" IS NOT DISTINCT FROM OLD."callerName"
      AND NEW."sourceRunRef" IS NOT DISTINCT FROM OLD."sourceRunRef"
      AND NEW."sourceMessageRef" IS NOT DISTINCT FROM OLD."sourceMessageRef"
      AND NEW.summary IS NOT DISTINCT FROM OLD.summary
      AND NEW.checked IS NOT DISTINCT FROM OLD.checked
      AND NEW."turnRunRef" IS NOT DISTINCT FROM OLD."turnRunRef"
      AND NEW."turnAt" IS NOT DISTINCT FROM OLD."turnAt"
      AND NEW."turnError" IS NOT DISTINCT FROM OLD."turnError"
      AND NEW."createdAt" IS NOT DISTINCT FROM OLD."createdAt"
      AND NEW.status IS NOT DISTINCT FROM OLD.status
      AND NEW.reply IS NOT DISTINCT FROM OLD.reply
      AND NEW."replyMessageRef" IS NOT DISTINCT FROM OLD."replyMessageRef"
      AND NEW."closedAt" IS NOT DISTINCT FROM OLD."closedAt"
      AND (NEW."agentBotId" IS NOT DISTINCT FROM OLD."agentBotId" OR NEW."agentBotId" IS NULL)
      AND (NEW."chatThreadId" IS NOT DISTINCT FROM OLD."chatThreadId" OR NEW."chatThreadId" IS NULL)
      AND (NEW."chatBotId" IS NOT DISTINCT FROM OLD."chatBotId" OR NEW."chatBotId" IS NULL)
      AND (NEW."chatGroupId" IS NOT DISTINCT FROM OLD."chatGroupId" OR NEW."chatGroupId" IS NULL)
      AND (NEW."callerBotId" IS NOT DISTINCT FROM OLD."callerBotId" OR NEW."callerBotId" IS NULL)
      AND (NEW."requestedByUserId" IS NOT DISTINCT FROM OLD."requestedByUserId" OR NEW."requestedByUserId" IS NULL)
      AND (NEW."repliedByUserId" IS NOT DISTINCT FROM OLD."repliedByUserId" OR NEW."repliedByUserId" IS NULL) THEN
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

COMMIT;
