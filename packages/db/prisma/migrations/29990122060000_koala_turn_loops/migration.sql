-- Koala fork, memoria fase 5, decisione di chi guida (19/11): every agent run in a chat is a
-- loop with only two kinds of exit, the goal (the run completed) and the budget (steps, time,
-- tokens). The rule «two rounds without improvement» stays for routines and jobs that have a
-- measure. Koala Gateway counts each answer call of a run as one step and refuses the calls
-- past the budget; the time counts from the start of the run's current attempt, so a run that
-- waited hours for an approval is not out of time when it resumes.
-- Additive: one column with a default on koala_work_loops (new in fase 5, empty in every
-- installed copy), one index, functions and a trigger on runs for status changes.
BEGIN;

ALTER TABLE koala_work_loops ADD COLUMN IF NOT EXISTS "flatExit" BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS koala_work_loops_turn ON koala_work_loops("runId")
  WHERE kind = 'agent' AND "runId" IS NOT NULL;

-- The same scoring as before, with the flat exit only where the loop has one.
CREATE OR REPLACE FUNCTION koala_loop_score_round(target_loop TEXT, target_round INTEGER, p_score NUMERIC,
  p_evaluator TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  l RECORD;
  better BOOLEAN;
  flat INTEGER;
  next_status TEXT := 'running';
BEGIN
  SELECT * INTO l FROM public.koala_work_loops WHERE id = target_loop FOR UPDATE;
  IF l.id IS NULL OR NOT public.koala_loop_here(l."spaceId") THEN
    RAISE EXCEPTION 'koala loop: not permitted' USING ERRCODE = '42501';
  END IF;
  IF p_evaluator IS DISTINCT FROM l."evaluatorId" OR p_evaluator = l."executorId" THEN
    RAISE EXCEPTION 'koala loop: only the declared evaluator scores, never the executor' USING ERRCODE = '42501';
  END IF;
  better := p_score IS NOT NULL AND p_score > l.best;
  UPDATE public.koala_work_loop_rounds SET status = 'scored', score = p_score, improved = better,
      "scoredAt" = CURRENT_TIMESTAMP
    WHERE "loopId" = l.id AND round = target_round AND status = 'open';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'koala loop: no such open round' USING ERRCODE = '23514';
  END IF;
  flat := CASE WHEN better THEN 0 ELSE l."flatRounds" + 1 END;
  IF l.status = 'running' THEN
    IF p_score IS NOT NULL AND p_score >= l.goal THEN next_status := 'goal';
    ELSIF l."flatExit" AND flat >= 2 THEN next_status := 'flat';
    END IF;
  ELSE
    next_status := l.status;
  END IF;
  UPDATE public.koala_work_loops SET best = GREATEST(best, COALESCE(p_score, best)), "flatRounds" = flat,
      status = next_status,
      "stoppedAt" = CASE WHEN next_status <> 'running' THEN COALESCE("stoppedAt", CURRENT_TIMESTAMP) END
    WHERE id = l.id;
  IF next_status = 'running' AND l.rounds >= l."maxRounds" THEN
    PERFORM public.koala_loop_spend(l.id, 'giri');
    RETURN 'budget';
  END IF;
  RETURN next_status;
END $$;

-- One step of a run's turn: Koala Gateway asks before each answer call. Starts the run's loop on
-- its first call; returns the loop and null when the call may go, or why it may not.
CREATE OR REPLACE FUNCTION koala_turn_step(target_run TEXT, max_steps INTEGER, max_ms BIGINT, max_tokens BIGINT)
RETURNS TABLE (loop_id TEXT, reason TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  r RECORD;
  l RECORD;
  attempt_start TIMESTAMP(3);
BEGIN
  SELECT x.id, x."spaceId", x."botId", x.status INTO r FROM public.runs x WHERE x.id = target_run;
  -- A call that names no run of this installation is not a turn: nothing to count.
  IF r.id IS NULL OR NOT public.koala_loop_here(r."spaceId") THEN
    RETURN QUERY SELECT NULL::text, NULL::text; RETURN;
  END IF;
  INSERT INTO public.koala_work_loops (id, "spaceId", kind, "runId", "executorKind", "executorId",
      "evaluatorKind", "evaluatorId", goal, baseline, best, "maxRounds", "maxMs", "maxTokens",
      "deadlineAt", "flatExit")
    VALUES (gen_random_uuid()::text, r."spaceId", 'agent', r.id, 'agent', r."botId", 'code',
      'code:koala-turno', 1, 0, 0, max_steps, max_ms, max_tokens,
      CURRENT_TIMESTAMP + make_interval(secs => max_ms / 1000.0), false)
    ON CONFLICT ("runId") WHERE kind = 'agent' AND "runId" IS NOT NULL DO NOTHING;
  SELECT * INTO l FROM public.koala_work_loops w WHERE w."runId" = r.id AND w.kind = 'agent' FOR UPDATE;
  -- A run that finished and came back keeps counting where it was.
  IF l.status = 'goal' AND r.status IN ('queued', 'running') THEN
    UPDATE public.koala_work_loops SET status = 'running', "stoppedAt" = NULL WHERE id = l.id;
    l.status := 'running';
  END IF;
  IF l.status = 'goal' THEN RETURN QUERY SELECT l.id, 'ciclo concluso: obiettivo raggiunto'::text; RETURN; END IF;
  IF l.status <> 'running' THEN
    RETURN QUERY SELECT l.id, ('ciclo fermo: budget finito ('
      || CASE l."budgetSpent" WHEN 'giri' THEN 'passi' ELSE COALESCE(l."budgetSpent", 'passi') END || ')')::text;
    RETURN;
  END IF;
  SELECT max(a."startedAt") INTO attempt_start FROM public.attempts a WHERE a."runId" = r.id AND a.status = 'running';
  IF CURRENT_TIMESTAMP >= COALESCE(attempt_start, l."startedAt") + make_interval(secs => l."maxMs" / 1000.0) THEN
    PERFORM public.koala_loop_spend(l.id, 'tempo');
    RETURN QUERY SELECT l.id, 'ciclo fermo: budget finito (tempo)'::text; RETURN;
  END IF;
  IF l."maxTokens" IS NOT NULL AND l."tokensUsed" >= l."maxTokens" THEN
    PERFORM public.koala_loop_spend(l.id, 'token');
    RETURN QUERY SELECT l.id, 'ciclo fermo: budget finito (token)'::text; RETURN;
  END IF;
  IF l.rounds >= l."maxRounds" THEN
    PERFORM public.koala_loop_spend(l.id, 'giri');
    RETURN QUERY SELECT l.id, 'ciclo fermo: budget finito (passi)'::text; RETURN;
  END IF;
  UPDATE public.koala_work_loops SET rounds = rounds + 1 WHERE id = l.id;
  RETURN QUERY SELECT l.id, NULL::text;
END $$;

-- The goal of a run's turn: the run completed.
CREATE OR REPLACE FUNCTION koala_turn_goal() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.koala_work_loops SET status = 'goal', "stoppedAt" = CURRENT_TIMESTAMP
    WHERE "runId" = NEW.id AND kind = 'agent' AND status = 'running';
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_turn_goal ON runs;
CREATE TRIGGER koala_turn_goal AFTER UPDATE OF status ON runs
  FOR EACH ROW WHEN (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed')
  EXECUTE FUNCTION koala_turn_goal();

REVOKE ALL ON FUNCTION koala_turn_step(TEXT, INTEGER, BIGINT, BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_turn_goal() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_turn_step(TEXT, INTEGER, BIGINT, BIGINT) TO rakazo_app;
COMMIT;
