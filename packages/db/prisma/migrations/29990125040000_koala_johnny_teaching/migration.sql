-- Koala fork, Johnny (20/11/2026), decision of the owner: in a turn a message of Johnny woke,
-- nothing waits on Johnny. What Johnny teaches the agent saves by itself (in code); a request that
-- still needs a person (outside content or client data in the turn, or any other approval) goes to
-- the agent's owner, whose models run that turn. Additive: one function, and the function that
-- opens a pending request is replaced to ask the owner. No row is changed.
BEGIN;

-- The agent's owner, for a turn started by a message of Johnny in someone else's agent: the
-- turn's person wrote the message, and is Johnny (an account Johnny uses, or the answer to a
-- case). NULL for every other turn, and when Johnny owns the agent.
CREATE OR REPLACE FUNCTION koala_johnny_turn_owner(target_run TEXT) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT b."userId" FROM public.runs r
    JOIN public.bots b ON b.id = r."botId"
    JOIN public.messages m ON m.id = r."sourceMessageId" AND m."threadId" = r."threadId"
  WHERE r.id = target_run
    AND (public.app_rls_bypass() OR r."spaceId" = NULLIF(current_setting('app.space_id', true), ''))
    AND m.role = 'user' AND m."authorUserId" = r."userId"
    AND b."userId" IS DISTINCT FROM r."userId"
    AND (EXISTS (SELECT 1 FROM public.koala_support_people p
          WHERE p."spaceId" = r."spaceId" AND p."userId" = r."userId")
      OR EXISTS (SELECT 1 FROM public.koala_support_requests q
          WHERE q."spaceId" = r."spaceId" AND q."replyMessageRef" = m.id))
$$;
REVOKE ALL ON FUNCTION koala_johnny_turn_owner(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_johnny_turn_owner(TEXT) TO rakazo_app;

-- From 29990122080000_koala_pending_codes; only the person asked changes for a turn of Johnny.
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
          effect."threadId", target_message,
          COALESCE(public.koala_johnny_turn_owner(effect."runId"), effect."userId"),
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

COMMIT;
