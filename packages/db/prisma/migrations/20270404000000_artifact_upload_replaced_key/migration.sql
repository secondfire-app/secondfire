-- SECONDFIRE: upload-quota
ALTER TABLE "artifact_upload_parts" ADD COLUMN "replacedStorageKey" TEXT;

CREATE INDEX "artifact_upload_parts_replacedStorageKey_idx" ON "artifact_upload_parts"("replacedStorageKey");
