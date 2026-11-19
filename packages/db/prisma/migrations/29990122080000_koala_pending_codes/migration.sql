-- Koala fork, memoria fase 5, ritocco di chi guida (19/11): a short code to answer a waiting
-- approval from email or WhatsApp («sì 4KX9P2»). Six characters without the ones that read
-- alike (0, O, 1, I, L), unique among the requests of the space that still wait, and good only
-- while its request waits: once answered, expired or revoked it frees. The long pending id stays
-- inside, for the app and the database.
-- Additive: one nullable column and one partial index on koala_pending_approvals (new in fase 5,
-- empty in every installed copy); no existing row changes.
BEGIN;

ALTER TABLE koala_pending_approvals ADD COLUMN IF NOT EXISTS "shortCode" TEXT
  CHECK ("shortCode" IS NULL OR "shortCode" ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$');
CREATE UNIQUE INDEX IF NOT EXISTS koala_pending_approvals_open_code
  ON koala_pending_approvals("spaceId", "shortCode") WHERE status = 'waiting';

CREATE OR REPLACE FUNCTION koala_pending_code() RETURNS TEXT
LANGUAGE sql VOLATILE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '')
  FROM generate_series(1, 6)
$$;

-- Opens (or reopens) the pending id of an action, with its short code, in the transaction that
-- pauses its run. A reopened one keeps its code.
CREATE OR REPLACE FUNCTION koala_pending_approval_open(target_effect TEXT, target_message TEXT, expires_in_ms BIGINT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  effect RECORD;
  waiting_id TEXT;
  attempt INTEGER := 0;
BEGIN
  SELECT e.id, e."spaceId", e."runId", e.kind, e.request, e.status, r."threadId", r."userId", r.status AS run_status
    INTO effect FROM public.external_effects e JOIN public.runs r ON r.id = e."runId"
    WHERE e.id = target_effect;
  -- Nothing to wait on (or not this space's): the pause goes on as before, without a pending id.
  IF effect.id IS NULL OR effect.status <> 'intended' OR effect.run_status <> 'waiting_input'
    OR (NOT public.app_rls_bypass()
      AND effect."spaceId" IS DISTINCT FROM NULLIF(current_setting('app.space_id', true), '')) THEN
    RETURN NULL;
  END IF;
  LOOP
    attempt := attempt + 1;
    BEGIN
      INSERT INTO public.koala_pending_approvals AS p
          (id, "spaceId", "runId", "effectId", "threadId", "messageId", "askedUserId", kind, "subjectVersion",
           "expiresAt", "shortCode")
        VALUES ('kp_' || replace(gen_random_uuid()::text, '-', ''), effect."spaceId", effect."runId", effect.id,
          effect."threadId", target_message, effect."userId",
          CASE WHEN effect.kind ~ '^[A-Za-z0-9_.:-]{1,128}$' THEN effect.kind ELSE 'tool' END,
          public.koala_effect_version(effect.request),
          CASE WHEN expires_in_ms IS NULL THEN NULL
            ELSE CURRENT_TIMESTAMP + make_interval(secs => expires_in_ms / 1000.0) END,
          public.koala_pending_code())
        ON CONFLICT ("effectId") DO UPDATE SET "messageId" = EXCLUDED."messageId",
          "subjectVersion" = EXCLUDED."subjectVersion", "expiresAt" = EXCLUDED."expiresAt",
          "shortCode" = COALESCE(p."shortCode", EXCLUDED."shortCode")
          WHERE p.status = 'waiting'
        RETURNING p.id INTO waiting_id;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      -- Another waiting request of the space drew the same code: draw again.
      IF attempt >= 20 THEN RAISE; END IF;
    END;
  END LOOP;
  IF waiting_id IS NULL THEN
    SELECT p.id INTO waiting_id FROM public.koala_pending_approvals p WHERE p."effectId" = effect.id;
  END IF;
  RETURN waiting_id;
END $$;

REVOKE ALL ON FUNCTION koala_pending_code() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_pending_code() TO rakazo_app;
COMMIT;
