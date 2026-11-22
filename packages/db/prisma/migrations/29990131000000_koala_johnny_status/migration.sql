-- Koala fork, lo stato di Johnny si vede (22/11/2026), asked by the owner: «Non riesco a capire se
-- hai ricevuto il messaggio e se stai pensando». Whoever writes to Johnny now sees, in the chat,
-- whether the case arrived, whether the direction's bridge handed it over, and a short note of
-- what the direction is doing.
-- Additive: three nullable columns on the case, two on Johnny's accounts, one trigger. No existing
-- row changes; nothing is deleted. Reversible: dropping the trigger and the five columns turns it
-- off.
--
-- Who changes what:
-- - "deliveredAt", "lastActivityAt" and "statusNote" of a case: only an account that acts as
--   Johnny in the company (koala_support_people) and manages it, and only while the case is open.
--   The moments are the database's clock, never the caller's.
-- - "bridgeSeenAt" and "bridgeConnection" of Johnny's account: the API writes them, as the system,
--   while that account's live stream of the cases is open.
-- Who reads: the API answers a reader of the chat with the state of the chat's latest case, after
-- its own check (koala_can_read_thread). No policy for people changes: the cases stay readable by
-- the owner and the administrators only.
BEGIN;

ALTER TABLE koala_support_requests ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP(3);
ALTER TABLE koala_support_requests ADD COLUMN IF NOT EXISTS "lastActivityAt" TIMESTAMP(3);
ALTER TABLE koala_support_requests ADD COLUMN IF NOT EXISTS "statusNote" TEXT
  CHECK ("statusNote" IS NULL OR char_length("statusNote") BETWEEN 1 AND 80);

ALTER TABLE koala_support_people ADD COLUMN IF NOT EXISTS "bridgeSeenAt" TIMESTAMP(3);
ALTER TABLE koala_support_people ADD COLUMN IF NOT EXISTS "bridgeConnection" TEXT
  CHECK ("bridgeConnection" IS NULL OR char_length("bridgeConnection") <= 64);
GRANT UPDATE ("bridgeSeenAt", "bridgeConnection") ON koala_support_people TO rakazo_app;

-- The state of a case changes only by Johnny's own account, only while the case is open. Runs
-- after koala_support_request_row (same table, later name), which already keeps the case itself
-- as it was passed.
CREATE OR REPLACE FUNCTION koala_support_request_status_row() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."deliveredAt" IS NOT NULL OR NEW."lastActivityAt" IS NOT NULL
        OR NEW."statusNote" IS NOT NULL THEN
      RAISE EXCEPTION 'koala johnny: a new case has no state yet' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."deliveredAt" IS NOT DISTINCT FROM OLD."deliveredAt"
      AND NEW."lastActivityAt" IS NOT DISTINCT FROM OLD."lastActivityAt"
      AND NEW."statusNote" IS NOT DISTINCT FROM OLD."statusNote" THEN
    RETURN NEW;
  END IF;
  IF OLD.status <> 'open' OR NEW.status <> 'open' THEN
    RAISE EXCEPTION 'koala johnny: the state of a case changes only while it is open'
      USING ERRCODE = '23514';
  END IF;
  IF NOT public.app_rls_bypass() AND NOT (public.koala_johnny_manager(NEW."spaceId")
      AND EXISTS (SELECT 1 FROM public.koala_support_people p
        WHERE p."spaceId" = NEW."spaceId" AND p."userId" = actor)) THEN
    RAISE EXCEPTION 'koala johnny: only Johnny''s account changes the state of a case'
      USING ERRCODE = '42501';
  END IF;
  -- Handed over once: the first confirmation stays, and it is never taken back.
  IF OLD."deliveredAt" IS NOT NULL THEN
    NEW."deliveredAt" := OLD."deliveredAt";
  ELSIF NEW."deliveredAt" IS NOT NULL THEN
    NEW."deliveredAt" := CURRENT_TIMESTAMP;
  END IF;
  IF NEW."lastActivityAt" IS DISTINCT FROM OLD."lastActivityAt" THEN
    IF NEW."lastActivityAt" IS NULL THEN
      RAISE EXCEPTION 'koala johnny: the last activity of a case is never cleared'
        USING ERRCODE = '23514';
    END IF;
    NEW."lastActivityAt" := CURRENT_TIMESTAMP;
  END IF;
  -- A note is words of the direction about a case it holds: never before the hand-over.
  IF NEW."statusNote" IS NOT NULL AND NEW."deliveredAt" IS NULL THEN
    RAISE EXCEPTION 'koala johnny: a note needs a case handed over' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION koala_support_request_status_row() FROM PUBLIC;
DROP TRIGGER IF EXISTS koala_support_request_status_row ON koala_support_requests;
CREATE TRIGGER koala_support_request_status_row BEFORE INSERT OR UPDATE ON koala_support_requests
  FOR EACH ROW EXECUTE FUNCTION koala_support_request_status_row();

-- The chat's latest case is read through koala_support_requests_chat_time, which already exists.

COMMIT;
