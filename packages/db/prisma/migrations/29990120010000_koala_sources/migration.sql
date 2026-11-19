-- Koala fork, memoria fase 2, blocco B: sources of a practice, their versions and passages.
-- Additive: new tables, functions and policies, plus one restrictive policy on artifacts that
-- keeps a source's file out of the ordinary file paths. No row is changed.
-- A version is never overwritten: a new version of the same document is a new row. A passage
-- has a stable id; a citation reopens exactly that passage of that version.
BEGIN;

-- Who may bring a source into a practice: a company person on it (or a manager) asking in
-- person, or background work that was given the practice.
CREATE OR REPLACE FUNCTION koala_practice_can_contribute(target_practice TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.koala_practices p
    WHERE p.id = target_practice AND p.status = 'open'
      AND p.id IN (SELECT public.koala_visible_practices())
      AND (NOT public.koala_practice_person_request() OR public.koala_practice_can_manage(p.id)
        OR EXISTS (SELECT 1 FROM public.koala_practice_members pm
          WHERE pm."practiceId" = p.id AND pm."removedAt" IS NULL AND pm.role = 'member'
            AND pm."userId" = NULLIF(current_setting('app.user_id', true), '')
            AND public.koala_practice_insider(p."spaceId"))))
$$;

CREATE TABLE IF NOT EXISTS koala_sources (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  -- Sealed with the company key when content encryption is on.
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 4000),
  "createdByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "revokedReason" TEXT CHECK ("revokedReason" IS NULL OR char_length("revokedReason") <= 4000),
  UNIQUE ("spaceId", id),
  UNIQUE ("spaceId", "practiceId", id),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_sources_practice_idx ON koala_sources("practiceId", "createdAt");

CREATE TABLE IF NOT EXISTS koala_source_versions (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  -- The encrypted file, stored like any other file; deleting it while a version names it fails.
  "artifactId" TEXT NOT NULL REFERENCES artifacts(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "fileName" TEXT NOT NULL CHECK (char_length("fileName") BETWEEN 1 AND 255),
  "mimeType" TEXT NOT NULL CHECK (char_length("mimeType") BETWEEN 1 AND 255),
  size BIGINT NOT NULL CHECK (size >= 0),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- The date the document itself carries, when a person or the reader knows it.
  "documentDate" DATE,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "broughtByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "broughtByName" TEXT NOT NULL DEFAULT '' CHECK (char_length("broughtByName") <= 200),
  channel TEXT NOT NULL CHECK (channel IN ('upload', 'email', 'web', 'agent')),
  -- Who stands behind the content: a person, an agent, or the outside world.
  origin TEXT NOT NULL CHECK (origin IN ('person', 'agent', 'external')),
  extraction TEXT NOT NULL CHECK (extraction IN ('done', 'unsupported', 'failed')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  UNIQUE ("sourceId", version),
  UNIQUE ("spaceId", id),
  UNIQUE ("spaceId", "practiceId", "sourceId", id),
  FOREIGN KEY ("spaceId", "practiceId", "sourceId") REFERENCES koala_sources("spaceId", "practiceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_source_versions_artifact_idx ON koala_source_versions("artifactId");
CREATE INDEX IF NOT EXISTS koala_source_versions_practice_idx ON koala_source_versions("practiceId");

CREATE TABLE IF NOT EXISTS koala_source_passages (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  ordinal INTEGER NOT NULL CHECK (ordinal > 0),
  locator TEXT NOT NULL CHECK (char_length(locator) BETWEEN 1 AND 200),
  -- Sealed with the company key when content encryption is on.
  text TEXT NOT NULL,
  "textSha256" TEXT NOT NULL CHECK ("textSha256" ~ '^[0-9a-f]{64}$'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("versionId", ordinal),
  FOREIGN KEY ("spaceId", "practiceId", "sourceId", "versionId")
    REFERENCES koala_source_versions("spaceId", "practiceId", "sourceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_source_passages_practice_idx ON koala_source_passages("practiceId", "versionId");

-- What a source says never changes. Only a revocation, once, may be written on it.
CREATE OR REPLACE FUNCTION koala_source_immutable() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  revocation CONSTANT text[] := ARRAY['revokedAt', 'revokedByUserId', 'revokedReason'];
BEGIN
  IF TG_TABLE_NAME = 'koala_source_passages'
    OR (to_jsonb(NEW) - revocation) IS DISTINCT FROM (to_jsonb(OLD) - revocation)
    OR (to_jsonb(OLD)->>'revokedAt' IS NOT NULL
      AND to_jsonb(NEW)->>'revokedAt' IS DISTINCT FROM to_jsonb(OLD)->>'revokedAt') THEN
    RAISE EXCEPTION 'koala source: % rows are immutable', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_source_immutable ON koala_sources;
CREATE TRIGGER koala_source_immutable BEFORE UPDATE ON koala_sources
  FOR EACH ROW EXECUTE FUNCTION koala_source_immutable();
DROP TRIGGER IF EXISTS koala_source_immutable ON koala_source_versions;
CREATE TRIGGER koala_source_immutable BEFORE UPDATE ON koala_source_versions
  FOR EACH ROW EXECUTE FUNCTION koala_source_immutable();
DROP TRIGGER IF EXISTS koala_source_immutable ON koala_source_passages;
CREATE TRIGGER koala_source_immutable BEFORE UPDATE ON koala_source_passages
  FOR EACH ROW EXECUTE FUNCTION koala_source_immutable();

-- The file of a version belongs to the same company and to nobody else's practice.
CREATE OR REPLACE FUNCTION koala_source_version_file() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.artifacts a WHERE a.id = NEW."artifactId" AND a."spaceId" = NEW."spaceId")
    OR EXISTS (SELECT 1 FROM public.koala_source_versions v
      WHERE v."artifactId" = NEW."artifactId" AND v.id <> NEW.id) THEN
    RAISE EXCEPTION 'koala source: the file belongs elsewhere' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_source_version_file ON koala_source_versions;
CREATE TRIGGER koala_source_version_file BEFORE INSERT ON koala_source_versions
  FOR EACH ROW EXECUTE FUNCTION koala_source_version_file();

-- The files of sources never show through the ordinary file screens, searches or deletions,
-- not even to the people of the practice: only the source service reads them, after its own
-- practice check. A space's own system work (storage moves, key rotation) still sees them.
CREATE OR REPLACE FUNCTION koala_practice_hidden_artifacts() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT v."artifactId" FROM public.koala_source_versions v
  WHERE v."spaceId" = NULLIF(current_setting('app.space_id', true), '')
$$;

-- Readable passages: of a practice this context sees, of a version and source not revoked.
CREATE OR REPLACE FUNCTION koala_source_readable_versions() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT v.id FROM public.koala_source_versions v JOIN public.koala_sources s ON s.id = v."sourceId"
  WHERE v."practiceId" IN (SELECT public.koala_visible_practices())
    AND v."revokedAt" IS NULL AND s."revokedAt" IS NULL
$$;

ALTER TABLE koala_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_source_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_source_passages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_practice_system ON koala_sources;
CREATE POLICY koala_practice_system ON koala_sources USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_read ON koala_sources;
CREATE POLICY koala_practice_read ON koala_sources FOR SELECT
  USING ("practiceId" IN (SELECT koala_visible_practices()));
DROP POLICY IF EXISTS koala_practice_insert ON koala_sources;
CREATE POLICY koala_practice_insert ON koala_sources FOR INSERT WITH CHECK (
  koala_practice_can_contribute("practiceId") AND "revokedAt" IS NULL
  AND "createdByUserId" = NULLIF(current_setting('app.user_id', true), ''));
DROP POLICY IF EXISTS koala_practice_update ON koala_sources;
CREATE POLICY koala_practice_update ON koala_sources FOR UPDATE
  USING (koala_practice_can_manage("practiceId")) WITH CHECK (koala_practice_can_manage("practiceId"));

DROP POLICY IF EXISTS koala_practice_system ON koala_source_versions;
CREATE POLICY koala_practice_system ON koala_source_versions USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_read ON koala_source_versions;
CREATE POLICY koala_practice_read ON koala_source_versions FOR SELECT
  USING ("practiceId" IN (SELECT koala_visible_practices()));
DROP POLICY IF EXISTS koala_practice_insert ON koala_source_versions;
CREATE POLICY koala_practice_insert ON koala_source_versions FOR INSERT WITH CHECK (
  koala_practice_can_contribute("practiceId") AND "revokedAt" IS NULL
  AND "broughtByUserId" = NULLIF(current_setting('app.user_id', true), '')
  -- Only a person's own request may say a person stands behind the content.
  AND (origin <> 'person' OR (SELECT koala_practice_person_request())));
DROP POLICY IF EXISTS koala_practice_update ON koala_source_versions;
CREATE POLICY koala_practice_update ON koala_source_versions FOR UPDATE
  USING (koala_practice_can_manage("practiceId")) WITH CHECK (koala_practice_can_manage("practiceId"));

DROP POLICY IF EXISTS koala_practice_system ON koala_source_passages;
CREATE POLICY koala_practice_system ON koala_source_passages USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_read ON koala_source_passages;
CREATE POLICY koala_practice_read ON koala_source_passages FOR SELECT
  USING ("versionId" IN (SELECT koala_source_readable_versions()));
DROP POLICY IF EXISTS koala_practice_insert ON koala_source_passages;
CREATE POLICY koala_practice_insert ON koala_source_passages FOR INSERT
  WITH CHECK (koala_practice_can_contribute("practiceId"));

DROP POLICY IF EXISTS koala_practice_visibility ON artifacts;
CREATE POLICY koala_practice_visibility ON artifacts AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR id NOT IN (SELECT koala_practice_hidden_artifacts()));

REVOKE ALL ON FUNCTION koala_practice_can_contribute(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_practice_hidden_artifacts() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_source_readable_versions() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_source_version_file() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_practice_can_contribute(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_practice_hidden_artifacts() TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_source_readable_versions() TO rakazo_app;
COMMIT;
