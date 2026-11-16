-- Koala fork: service-owned provenance, independent of the external memory contents.
BEGIN;
CREATE TABLE IF NOT EXISTS koala_memory_receipts (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  path TEXT CHECK (path IS NULL OR char_length(path) BETWEEN 1 AND 512),
  "botId" TEXT,
  "botName" TEXT,
  "userId" TEXT,
  "userName" TEXT,
  "sourceAuthorUserId" TEXT,
  "sourceAuthorName" TEXT,
  "runId" TEXT,
  "sourceMessageId" TEXT,
  "sourceThreadId" TEXT,
  "toolName" TEXT NOT NULL,
  "originType" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Identity and source IDs are snapshots, not cascading foreign keys: deleting a person,
-- agent, run or chat must not erase the evidence that a memory write happened.
CREATE INDEX IF NOT EXISTS koala_memory_receipts_sheet_idx
  ON koala_memory_receipts ("spaceId", path, "createdAt" DESC, id DESC);
ALTER TABLE koala_memory_receipts ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_memory_receipts' AND policyname = 'koala_memory_receipts_tenant') THEN
    CREATE POLICY koala_memory_receipts_tenant ON koala_memory_receipts
      USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'koala_memory_receipts' AND policyname = 'koala_memory_receipts_system') THEN
    CREATE POLICY koala_memory_receipts_system ON koala_memory_receipts USING ((SELECT app_rls_bypass()));
  END IF;
END $$;
COMMIT;
