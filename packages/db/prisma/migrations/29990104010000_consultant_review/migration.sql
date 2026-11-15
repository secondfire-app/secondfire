-- Koala fork: bind new invitations to an address; old unbound links cannot be redeemed.
ALTER TABLE koala_consultant_invites ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
UPDATE koala_consultant_invites SET "cancelledAt" = CURRENT_TIMESTAMP
WHERE email = '' AND "usedAt" IS NULL AND "cancelledAt" IS NULL;

-- An inviter's deletion must not erase another person's assignment or conversations.
ALTER TABLE koala_consultant_assignments ALTER COLUMN "invitedByUserId" DROP NOT NULL;
ALTER TABLE koala_consultant_assignments DROP CONSTRAINT IF EXISTS "koala_consultant_assignments_invitedByUserId_fkey";
ALTER TABLE koala_consultant_assignments ADD CONSTRAINT "koala_consultant_assignments_invitedByUserId_fkey"
FOREIGN KEY ("invitedByUserId") REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE;
