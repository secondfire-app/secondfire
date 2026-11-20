-- Koala fork, Johnny (20/11/2026), second design: Johnny is one person of the company, not an
-- agent. «@Johnny» written by anyone of the company in any chat becomes a case of kind 'mention'
-- for the direction, with who wrote it, the words and the chat. Reading, answering and closing
-- cases stays with the owner and the administrators (Johnny's account is an administrator).
-- Additive: policies and the row trigger are replaced, no row is changed.
BEGIN;

CREATE OR REPLACE FUNCTION koala_support_request_limits(OUT per_person INT, OUT per_company INT)
LANGUAGE sql IMMUTABLE AS $$ SELECT 10, 30 $$;

-- Any person of the company may call Johnny, for themselves.
CREATE OR REPLACE FUNCTION koala_johnny_may_call(target_space TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_company_role(target_space) IS NOT NULL
$$;
REVOKE ALL ON FUNCTION koala_johnny_may_call(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_johnny_may_call(TEXT) TO rakazo_app;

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
    IF NOT bypass AND NOT (CASE WHEN NEW.kind = 'mention' THEN public.koala_johnny_may_call(NEW."spaceId")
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
REVOKE ALL ON FUNCTION koala_support_request_row() FROM PUBLIC;

-- Reading and closing stay with owner and administrators; a person of the company may write a
-- mention case for themselves (the trigger checks who).
DROP POLICY IF EXISTS koala_support_requests_manager ON koala_support_requests;
DROP POLICY IF EXISTS koala_support_requests_read ON koala_support_requests;
CREATE POLICY koala_support_requests_read ON koala_support_requests AS RESTRICTIVE FOR SELECT
  USING ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId"));
DROP POLICY IF EXISTS koala_support_requests_update ON koala_support_requests;
CREATE POLICY koala_support_requests_update ON koala_support_requests AS RESTRICTIVE FOR UPDATE
  USING ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId"))
  WITH CHECK ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId"));
DROP POLICY IF EXISTS koala_support_requests_insert ON koala_support_requests;
CREATE POLICY koala_support_requests_insert ON koala_support_requests AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()) OR koala_johnny_manager("spaceId")
    OR (kind = 'mention' AND koala_johnny_may_call("spaceId")));

COMMIT;
