-- A Page invitation covers its document. A paid revision has its own named company model.
BEGIN;
ALTER TABLE page_revision_requests ADD COLUMN "companyModelKey" text;
-- Existing pending requests have no recorded model grant. Preserve comments, drafts and history.
UPDATE page_revision_requests SET status='failed' WHERE status='pending';
COMMIT;
