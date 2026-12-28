-- Keep the previous writer's task-first order until the next deployment.
-- A clean install has already retired tasks and must keep the final constraints.
DO $$
BEGIN
  IF to_regclass('tasks') IS NULL THEN RETURN; END IF;

  -- Never detach callbacks or runs from their only parent.
  IF (SELECT count(*) FROM pg_constraint
      WHERE confrelid = 'tasks'::regclass AND contype = 'f' AND convalidated
        AND (conrelid, conname) IN (('task_callbacks'::regclass, 'task_callbacks_taskId_fkey'),
                                   ('runs'::regclass, 'runs_taskId_fkey'))) <> 2 THEN
    RAISE EXCEPTION 'Missing legacy task references during the return window';
  END IF;
  ALTER TABLE task_callbacks DROP CONSTRAINT "task_callbacks_run_fkey";
  DROP INDEX "runs_taskId_key";
END $$;
