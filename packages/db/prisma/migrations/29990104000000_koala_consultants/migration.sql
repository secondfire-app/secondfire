-- Koala fork. Additive and repeatable; no indexes or rewrites on upstream tables.
CREATE TABLE IF NOT EXISTS koala_consultant_accounts (
  "userId" TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  firm TEXT NOT NULL DEFAULT '', profession TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS koala_consultant_assignments (
  id TEXT PRIMARY KEY,
  "consultantId" TEXT NOT NULL REFERENCES koala_consultant_accounts("userId") ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "invitedByUserId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "removedAt" TIMESTAMP(3),
  UNIQUE ("spaceId", "consultantId")
);
CREATE INDEX IF NOT EXISTS koala_consultant_assignments_consultant_active_idx ON koala_consultant_assignments("consultantId", "removedAt");
CREATE TABLE IF NOT EXISTS koala_consultant_invites (
  id TEXT PRIMARY KEY, "tokenHash" TEXT NOT NULL UNIQUE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdByUserId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3), "cancelledAt" TIMESTAMP(3)
);
CREATE INDEX IF NOT EXISTS koala_consultant_invites_space_expiry_idx ON koala_consultant_invites("spaceId", "expiresAt");
CREATE TABLE IF NOT EXISTS koala_consultant_shares (
  id TEXT PRIMARY KEY,
  "pageId" TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL, "consultantId" TEXT NOT NULL,
  "sharedByUserId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "removedAt" TIMESTAMP(3),
  UNIQUE ("pageId", "consultantId"),
  FOREIGN KEY ("spaceId", "consultantId") REFERENCES koala_consultant_assignments("spaceId", "consultantId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_consultant_shares_consultant_active_idx ON koala_consultant_shares("spaceId", "consultantId", "removedAt");
CREATE TABLE IF NOT EXISTS koala_consultant_comments (
  id TEXT PRIMARY KEY,
  "shareId" TEXT NOT NULL REFERENCES koala_consultant_shares(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "authorUserId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  text TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 4000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS koala_consultant_comments_share_time_idx ON koala_consultant_comments("shareId", "createdAt");
CREATE TABLE IF NOT EXISTS koala_consultant_reads (
  "shareId" TEXT NOT NULL REFERENCES koala_consultant_shares(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "readAt" TIMESTAMP(3) NOT NULL, version INTEGER NOT NULL CHECK (version > 0),
  PRIMARY KEY ("shareId", "userId")
);

-- Tenant policies permit reads only. Writes use the named, narrowly checked service operations.
ALTER TABLE koala_consultant_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consultant_accounts_read ON koala_consultant_accounts;
CREATE POLICY consultant_accounts_read ON koala_consultant_accounts FOR SELECT
  USING ("userId" = NULLIF(current_setting('app.user_id', true), ''));
ALTER TABLE koala_consultant_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consultant_assignments_read ON koala_consultant_assignments;
CREATE POLICY consultant_assignments_read ON koala_consultant_assignments FOR SELECT USING (
  ("consultantId" = NULLIF(current_setting('app.user_id', true), '') AND "removedAt" IS NULL)
  OR ("spaceId" = NULLIF(current_setting('app.space_id', true), '') AND EXISTS (
    SELECT 1 FROM space_members m WHERE m."spaceId" = koala_consultant_assignments."spaceId"
      AND m."userId" = NULLIF(current_setting('app.user_id', true), '') AND 'owner' = ANY(string_to_array(m.role, ','))
  ))
);
ALTER TABLE koala_consultant_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consultant_invites_read ON koala_consultant_invites;
CREATE POLICY consultant_invites_read ON koala_consultant_invites FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '') AND EXISTS (
    SELECT 1 FROM space_members m WHERE m."spaceId" = koala_consultant_invites."spaceId"
      AND m."userId" = NULLIF(current_setting('app.user_id', true), '') AND 'owner' = ANY(string_to_array(m.role, ','))
  )
);
ALTER TABLE koala_consultant_shares ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consultant_shares_read ON koala_consultant_shares;
CREATE POLICY consultant_shares_read ON koala_consultant_shares FOR SELECT USING (
  EXISTS (SELECT 1 FROM pages p WHERE p.id = "pageId" AND p."spaceId" = NULLIF(current_setting('app.space_id', true), '') AND p."userId" = NULLIF(current_setting('app.user_id', true), ''))
  OR ("consultantId" = NULLIF(current_setting('app.user_id', true), '') AND "removedAt" IS NULL AND EXISTS (
    SELECT 1 FROM koala_consultant_assignments a WHERE a."spaceId" = koala_consultant_shares."spaceId" AND a."consultantId" = koala_consultant_shares."consultantId" AND a."removedAt" IS NULL
  ))
);
ALTER TABLE koala_consultant_comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consultant_comments_read ON koala_consultant_comments;
CREATE POLICY consultant_comments_read ON koala_consultant_comments FOR SELECT USING (
  EXISTS (SELECT 1 FROM koala_consultant_shares s WHERE s.id = "shareId")
);
ALTER TABLE koala_consultant_reads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consultant_reads_read ON koala_consultant_reads;
CREATE POLICY consultant_reads_read ON koala_consultant_reads FOR SELECT USING (
  "userId" = NULLIF(current_setting('app.user_id', true), '') AND EXISTS (SELECT 1 FROM koala_consultant_shares s WHERE s.id = "shareId")
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounts','assignments','invites','shares','comments','reads'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS consultant_system ON %I', 'koala_consultant_' || t);
    EXECUTE format('CREATE POLICY consultant_system ON %I USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()))', 'koala_consultant_' || t);
  END LOOP;
END $$;
