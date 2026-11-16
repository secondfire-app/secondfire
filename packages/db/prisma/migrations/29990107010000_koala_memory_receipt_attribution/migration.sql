-- Koala fork: upgrade the already-applied receipt schema without rewriting its migration.
BEGIN;
ALTER TABLE koala_memory_receipts ADD COLUMN IF NOT EXISTS "startedByPerson" BOOLEAN;
ALTER TABLE koala_memory_receipts ADD COLUMN IF NOT EXISTS "routineName" TEXT;
-- Recover the known human origins of existing receipts; unknown/deleted follow-up sources stay false.
-- Routine names cannot be recovered as historical snapshots, so old receipts retain NULL.
UPDATE koala_memory_receipts r SET "startedByPerson" =
  (r."botId" IS NULL AND r."runId" IS NULL)
  OR r."originType" IN ('user', 'call_end')
  OR (r."originType" = 'follow_up' AND EXISTS (
    SELECT 1 FROM messages m WHERE m.id = r."sourceMessageId" AND m.role = 'user'))
WHERE r."startedByPerson" IS NULL;
UPDATE koala_memory_receipts SET "startedByPerson" = false WHERE "startedByPerson" IS NULL;
ALTER TABLE koala_memory_receipts ALTER COLUMN "startedByPerson" SET DEFAULT false;
ALTER TABLE koala_memory_receipts ALTER COLUMN "startedByPerson" SET NOT NULL;
-- Non-sheet evidence from the previous policy is no longer part of sheet history.
DELETE FROM koala_memory_receipts WHERE path IS NULL OR char_length(normalize(path, NFC)) > 512;
UPDATE koala_memory_receipts SET path = normalize(path, NFC) WHERE path <> normalize(path, NFC);
ALTER TABLE koala_memory_receipts ALTER COLUMN path SET NOT NULL;
CREATE INDEX IF NOT EXISTS koala_memory_receipts_lookup_idx
  ON koala_memory_receipts ("spaceId", lower(path), "createdAt" DESC, id DESC);
COMMIT;
