-- Koala fork, memoria fase 5, blocco D: three exits for every loop of an agent, a routine or a
-- background job: goal reached, budget spent (rounds, time or tokens), two rounds in a row
-- without improvement. The database keeps the count and refuses a round past an exit; Koala
-- Gateway refuses a model call of a loop that has stopped. Whoever executes never scores its own
-- work: the evaluator is declared when the loop starts and is never the executor.
-- Additive: two tables, functions, and one nullable column on the gateway's decision log
-- (koala_model_decisions."loopId"); adding it rewrites no row and changes no value.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_work_loops (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('agent', 'routine', 'background')),
  "runId" TEXT REFERENCES runs(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "routineId" TEXT REFERENCES routines(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "executorKind" TEXT NOT NULL CHECK ("executorKind" IN ('agent', 'routine', 'job')),
  "executorId" TEXT NOT NULL CHECK (char_length("executorId") BETWEEN 1 AND 200),
  "evaluatorKind" TEXT NOT NULL CHECK ("evaluatorKind" IN ('code', 'person', 'judge')),
  "evaluatorId" TEXT NOT NULL CHECK (char_length("evaluatorId") BETWEEN 1 AND 200),
  goal NUMERIC NOT NULL,
  baseline NUMERIC NOT NULL,
  best NUMERIC NOT NULL,
  "maxRounds" INTEGER NOT NULL CHECK ("maxRounds" BETWEEN 1 AND 1000),
  "maxMs" BIGINT NOT NULL CHECK ("maxMs" BETWEEN 1 AND 86400000),
  "maxTokens" BIGINT CHECK ("maxTokens" IS NULL OR "maxTokens" > 0),
  rounds INTEGER NOT NULL DEFAULT 0,
  "flatRounds" INTEGER NOT NULL DEFAULT 0,
  "tokensUsed" BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'goal', 'budget', 'flat')),
  -- Which budget ran out: rounds, time or tokens.
  "budgetSpent" TEXT CHECK ("budgetSpent" IN ('giri', 'tempo', 'token')),
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deadlineAt" TIMESTAMP(3) NOT NULL,
  "stoppedAt" TIMESTAMP(3),
  -- Whoever executes never scores itself.
  CHECK ("evaluatorId" <> "executorId"),
  CHECK ((status = 'budget') = ("budgetSpent" IS NOT NULL)),
  CHECK ((status = 'running') = ("stoppedAt" IS NULL))
);
CREATE INDEX IF NOT EXISTS koala_work_loops_space_idx ON koala_work_loops("spaceId", status, "startedAt");
CREATE INDEX IF NOT EXISTS koala_work_loops_run_idx ON koala_work_loops("runId");

CREATE TABLE IF NOT EXISTS koala_work_loop_rounds (
  "loopId" TEXT NOT NULL REFERENCES koala_work_loops(id) ON DELETE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  round INTEGER NOT NULL CHECK (round > 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'scored')),
  -- Null when the round failed: a failed round is a round without improvement.
  score NUMERIC,
  improved BOOLEAN,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "scoredAt" TIMESTAMP(3),
  PRIMARY KEY ("loopId", round)
);

ALTER TABLE koala_model_decisions ADD COLUMN IF NOT EXISTS "loopId" TEXT;

-- The loop's own space, or the system.
CREATE OR REPLACE FUNCTION koala_loop_here(target_space TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.app_rls_bypass() OR target_space = NULLIF(current_setting('app.space_id', true), '')
$$;

CREATE OR REPLACE FUNCTION koala_loop_start(target_space TEXT, p_kind TEXT, p_run TEXT, p_routine TEXT,
  p_executor_kind TEXT, p_executor TEXT, p_evaluator_kind TEXT, p_evaluator TEXT,
  p_goal NUMERIC, p_baseline NUMERIC, p_max_rounds INTEGER, p_max_ms BIGINT, p_max_tokens BIGINT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  loop_id TEXT := gen_random_uuid()::text;
BEGIN
  IF NOT public.koala_loop_here(target_space) THEN
    RAISE EXCEPTION 'koala loop: not permitted' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.koala_work_loops (id, "spaceId", kind, "runId", "routineId", "executorKind",
      "executorId", "evaluatorKind", "evaluatorId", goal, baseline, best, "maxRounds", "maxMs",
      "maxTokens", "deadlineAt")
    VALUES (loop_id, target_space, p_kind, p_run, p_routine, p_executor_kind, p_executor,
      p_evaluator_kind, p_evaluator, p_goal, p_baseline, p_baseline, p_max_rounds, p_max_ms,
      p_max_tokens, CURRENT_TIMESTAMP + make_interval(secs => p_max_ms / 1000.0));
  RETURN loop_id;
END $$;

-- Ends a loop on a budget, and says which one.
CREATE OR REPLACE FUNCTION koala_loop_spend(target_loop TEXT, which TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  UPDATE public.koala_work_loops SET status = 'budget', "budgetSpent" = which, "stoppedAt" = CURRENT_TIMESTAMP
    WHERE id = target_loop AND status = 'running'
$$;

-- The next round, or null once the loop is past one of its exits.
CREATE OR REPLACE FUNCTION koala_loop_open_round(target_loop TEXT) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  l RECORD;
BEGIN
  SELECT * INTO l FROM public.koala_work_loops WHERE id = target_loop FOR UPDATE;
  IF l.id IS NULL OR NOT public.koala_loop_here(l."spaceId") THEN
    RAISE EXCEPTION 'koala loop: not permitted' USING ERRCODE = '42501';
  END IF;
  IF l.status <> 'running' THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.koala_work_loop_rounds r WHERE r."loopId" = l.id AND r.status = 'open') THEN
    RAISE EXCEPTION 'koala loop: the open round must be scored first' USING ERRCODE = '23514';
  END IF;
  IF l.rounds >= l."maxRounds" THEN PERFORM public.koala_loop_spend(l.id, 'giri'); RETURN NULL; END IF;
  IF CURRENT_TIMESTAMP >= l."deadlineAt" THEN PERFORM public.koala_loop_spend(l.id, 'tempo'); RETURN NULL; END IF;
  IF l."maxTokens" IS NOT NULL AND l."tokensUsed" >= l."maxTokens" THEN
    PERFORM public.koala_loop_spend(l.id, 'token'); RETURN NULL;
  END IF;
  UPDATE public.koala_work_loops SET rounds = rounds + 1 WHERE id = l.id;
  INSERT INTO public.koala_work_loop_rounds ("loopId", "spaceId", round) VALUES (l.id, l."spaceId", l.rounds + 1);
  RETURN l.rounds + 1;
END $$;

-- The declared evaluator scores the open round. A failed round (null) is no improvement.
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
    ELSIF flat >= 2 THEN next_status := 'flat';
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

-- Koala Gateway asks before every model call of a loop: null lets it go, else why not.
CREATE OR REPLACE FUNCTION koala_loop_admits(target_loop TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  l RECORD;
BEGIN
  SELECT * INTO l FROM public.koala_work_loops WHERE id = target_loop FOR UPDATE;
  IF l.id IS NULL OR NOT public.koala_loop_here(l."spaceId") THEN RETURN 'ciclo sconosciuto'; END IF;
  IF l.status = 'running' AND CURRENT_TIMESTAMP >= l."deadlineAt" THEN
    PERFORM public.koala_loop_spend(l.id, 'tempo'); l.status := 'budget';
  ELSIF l.status = 'running' AND l."maxTokens" IS NOT NULL AND l."tokensUsed" >= l."maxTokens" THEN
    PERFORM public.koala_loop_spend(l.id, 'token'); l.status := 'budget';
  END IF;
  IF l.status = 'goal' THEN RETURN 'ciclo concluso: obiettivo raggiunto'; END IF;
  IF l.status = 'flat' THEN RETURN 'ciclo fermo: due giri di fila senza miglioramento'; END IF;
  IF l.status = 'budget' THEN RETURN 'ciclo fermo: budget finito'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.koala_work_loop_rounds r WHERE r."loopId" = l.id AND r.status = 'open') THEN
    RETURN 'ciclo senza giro aperto';
  END IF;
  RETURN NULL;
END $$;

-- What a model call of the loop used, counted against its token budget.
CREATE OR REPLACE FUNCTION koala_loop_charge(target_loop TEXT, tokens BIGINT) RETURNS BIGINT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  l RECORD;
BEGIN
  UPDATE public.koala_work_loops SET "tokensUsed" = "tokensUsed" + GREATEST(COALESCE(tokens, 0), 0)
    WHERE id = target_loop AND public.koala_loop_here("spaceId")
    RETURNING * INTO l;
  IF l.id IS NOT NULL AND l.status = 'running' AND l."maxTokens" IS NOT NULL AND l."tokensUsed" >= l."maxTokens" THEN
    PERFORM public.koala_loop_spend(l.id, 'token');
  END IF;
  RETURN l."tokensUsed";
END $$;

ALTER TABLE koala_work_loops ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_work_loop_rounds ENABLE ROW LEVEL SECURITY;
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['koala_work_loops', 'koala_work_loop_rounds'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS koala_loops_system ON %I', t);
    EXECUTE format('CREATE POLICY koala_loops_system ON %I USING ((SELECT app_rls_bypass()))', t);
    -- The owner and the administrators read how the loops of their company ended.
    EXECUTE format('DROP POLICY IF EXISTS koala_loops_read ON %I', t);
    EXECUTE format('CREATE POLICY koala_loops_read ON %I FOR SELECT USING ("spaceId" = NULLIF(current_setting(''app.space_id'', true), '''') AND koala_practice_space_manager("spaceId"))', t);
    -- Only the functions above write: the count is never the executor's to change.
    EXECUTE format('DROP POLICY IF EXISTS koala_loops_write ON %I', t);
    EXECUTE format('CREATE POLICY koala_loops_write ON %I AS RESTRICTIVE FOR INSERT WITH CHECK ((SELECT app_rls_bypass()))', t);
    EXECUTE format('DROP POLICY IF EXISTS koala_loops_update ON %I', t);
    EXECUTE format('CREATE POLICY koala_loops_update ON %I AS RESTRICTIVE FOR UPDATE USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()))', t);
    EXECUTE format('DROP POLICY IF EXISTS koala_loops_delete ON %I', t);
    EXECUTE format('CREATE POLICY koala_loops_delete ON %I AS RESTRICTIVE FOR DELETE USING ((SELECT app_rls_bypass()))', t);
  END LOOP;
END $$;
-- A loop names the run it belongs to: the fork's chat barriers apply.
SELECT public.koala_refresh_barriers(ARRAY['koala_work_loops']);

REVOKE ALL ON FUNCTION koala_loop_here(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_loop_start(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, BIGINT, BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_loop_spend(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_loop_open_round(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_loop_score_round(TEXT, INTEGER, NUMERIC, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_loop_admits(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_loop_charge(TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_loop_start(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, BIGINT, BIGINT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_loop_open_round(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_loop_score_round(TEXT, INTEGER, NUMERIC, TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_loop_admits(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_loop_charge(TEXT, BIGINT) TO rakazo_app;
COMMIT;
