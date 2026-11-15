-- Koala fork: personal acknowledgement, plus bounded outcome and activity lookups.
-- Additive and replayable; no message, run or approval state is changed.
BEGIN;
CREATE TABLE IF NOT EXISTS "koala_away_summary_reads" (
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "acknowledgedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("userId", "spaceId")
);
CREATE INDEX IF NOT EXISTS "koala_away_summary_reads_spaceId_idx" ON "koala_away_summary_reads"("spaceId");
ALTER TABLE "koala_away_summary_reads" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_away_summary_reads' AND policyname = 'koala_away_summary_tenant') THEN
    CREATE POLICY koala_away_summary_tenant ON "koala_away_summary_reads"
      USING ("spaceId" = NULLIF(current_setting('app.space_id', true), '')
         AND "userId" = NULLIF(current_setting('app.user_id', true), ''));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_away_summary_reads' AND policyname = 'koala_away_summary_system') THEN
    CREATE POLICY koala_away_summary_system ON "koala_away_summary_reads"
      USING ((SELECT app_rls_bypass()));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "koala_away_runs_idx" ON runs
  ("spaceId", "userId", (CASE WHEN status IN ('waiting_input', 'waiting_takeover') THEN "updatedAt" ELSE "completedAt" END) DESC, id)
  WHERE status IN ('completed', 'failed', 'waiting_input', 'waiting_takeover');
CREATE INDEX IF NOT EXISTS "koala_away_authored_messages_idx" ON messages
  ("authorUserId", "createdAt", "threadId") WHERE role = 'user';
COMMIT;
