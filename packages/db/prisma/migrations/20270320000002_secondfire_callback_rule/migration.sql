-- deferred
-- On a fresh install the backfill immediately before this migration created both.
-- On upgrades, restore both atomically before retire_tasks validates the foreign key.
DO $$
BEGIN
  IF to_regclass('tasks') IS NULL THEN RETURN; END IF;
  CREATE UNIQUE INDEX IF NOT EXISTS "runs_taskId_key" ON runs ("taskId");
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'task_callbacks'::regclass
                 AND conname = 'task_callbacks_run_fkey') THEN
    ALTER TABLE task_callbacks ADD CONSTRAINT "task_callbacks_run_fkey"
      FOREIGN KEY ("taskId") REFERENCES runs("taskId") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
  END IF;
END $$;
