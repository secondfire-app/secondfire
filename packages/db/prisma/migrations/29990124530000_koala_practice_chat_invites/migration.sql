-- Koala fork, chat di pratica (20/11/2026), blocco D: «Invita il commercialista» from a practice.
-- Additive: one new table, a function and policies. No row is changed.
-- The invitation of the company (koala_consultant_invites, made by the owner) is the one that
-- already exists: this table only remembers which practice it was for. Once the person with
-- that email is a consultant of the company, they are added to that practice and to nothing else.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_practice_invites (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  email TEXT NOT NULL CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 320),
  -- The company's invitation sent for it, when the consultant was not yet of the company.
  "consultantInviteId" TEXT REFERENCES koala_consultant_invites(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "invitedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "claimedAt" TIMESTAMP(3),
  "claimedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "cancelledAt" TIMESTAMP(3),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ("claimedAt" IS NULL OR "cancelledAt" IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS koala_practice_invites_pending_key
  ON koala_practice_invites("practiceId", email) WHERE "claimedAt" IS NULL AND "cancelledAt" IS NULL;
CREATE INDEX IF NOT EXISTS koala_practice_invites_email_idx
  ON koala_practice_invites(email) WHERE "claimedAt" IS NULL AND "cancelledAt" IS NULL;

DROP TRIGGER IF EXISTS koala_practice_fixed_owner ON koala_practice_invites;
CREATE TRIGGER koala_practice_fixed_owner BEFORE UPDATE ON koala_practice_invites
  FOR EACH ROW EXECUTE FUNCTION koala_practice_fixed_owner();

ALTER TABLE koala_practice_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_practice_chat_system ON koala_practice_invites;
CREATE POLICY koala_practice_chat_system ON koala_practice_invites USING ((SELECT app_rls_bypass()));
-- Who manages the practice sees, makes and cancels its invitations.
DROP POLICY IF EXISTS koala_practice_chat_read ON koala_practice_invites;
CREATE POLICY koala_practice_chat_read ON koala_practice_invites FOR SELECT
  USING (koala_practice_can_manage("practiceId"));
DROP POLICY IF EXISTS koala_practice_chat_write ON koala_practice_invites;
CREATE POLICY koala_practice_chat_write ON koala_practice_invites FOR INSERT WITH CHECK (
  koala_practice_can_manage("practiceId")
  AND "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND "invitedByUserId" = NULLIF(current_setting('app.user_id', true), '')
  AND "claimedAt" IS NULL AND "cancelledAt" IS NULL);
DROP POLICY IF EXISTS koala_practice_chat_update ON koala_practice_invites;
CREATE POLICY koala_practice_chat_update ON koala_practice_invites FOR UPDATE
  USING (koala_practice_can_manage("practiceId"))
  WITH CHECK (koala_practice_can_manage("practiceId") AND "claimedAt" IS NULL);
DROP POLICY IF EXISTS koala_practice_chat_delete ON koala_practice_invites;
CREATE POLICY koala_practice_chat_delete ON koala_practice_invites AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

-- The consultant of this session takes the practices they were invited to: only where the
-- invitation names their account's email, the company still has them as consultant, the
-- practice is open and the invitation was neither cancelled nor expired. The person who invited
-- them is recorded as who added them; the identity trigger of the members checks the rest.
CREATE OR REPLACE FUNCTION koala_practice_claim_invites() RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  me TEXT := NULLIF(current_setting('app.user_id', true), '');
  my_email TEXT;
  pending RECORD;
  claimed INTEGER := 0;
BEGIN
  IF me IS NULL THEN RETURN 0; END IF;
  SELECT lower(btrim(u.email)) INTO my_email FROM public."user" u
    JOIN public.koala_consultant_accounts k ON k."userId" = u.id WHERE u.id = me;
  IF my_email IS NULL THEN RETURN 0; END IF;
  FOR pending IN
    SELECT i.id, i."spaceId", i."practiceId", i."invitedByUserId" FROM public.koala_practice_invites i
      JOIN public.koala_practices p ON p.id = i."practiceId" AND p."spaceId" = i."spaceId" AND p.status = 'open'
      JOIN public.koala_consultant_assignments a ON a."spaceId" = i."spaceId"
        AND a."consultantId" = me AND a."removedAt" IS NULL
    WHERE i.email = my_email AND i."claimedAt" IS NULL AND i."cancelledAt" IS NULL
      AND i."expiresAt" > CURRENT_TIMESTAMP
    FOR UPDATE OF i
  LOOP
    INSERT INTO public.koala_practice_members (id, "spaceId", "practiceId", "userId", role, "addedByUserId")
    VALUES (gen_random_uuid()::text, pending."spaceId", pending."practiceId", me, 'consultant', pending."invitedByUserId")
    ON CONFLICT ("practiceId", "userId") WHERE "removedAt" IS NULL DO NOTHING;
    UPDATE public.koala_practice_invites SET "claimedAt" = CURRENT_TIMESTAMP, "claimedByUserId" = me
      WHERE id = pending.id;
    claimed := claimed + 1;
  END LOOP;
  RETURN claimed;
END $$;

REVOKE ALL ON FUNCTION koala_practice_claim_invites() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_practice_claim_invites() TO rakazo_app;
COMMIT;
