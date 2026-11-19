-- Koala fork, memoria fase 2, blocco C: facts with two dates and a life cycle, conflicts,
-- derivations (summaries, fingerprints, links, lessons) and the links that record what comes
-- from what. Additive: new tables, functions, triggers and policies. No existing row changes;
-- existing memory_documents stay space-level memory as they are.
--
-- A fact says when it is true in the world (validFrom .. validTo) and when Koala learned it
-- (learnedAt, always the moment the row is written). A change is a new version of the same
-- lineage; the old one becomes superseded, never deleted. Life cycle:
--   proposed -> confirmed | rejected;  confirmed -> active;  active -> superseded;  any -> revoked.
-- Only a person's own request may confirm, activate or revoke. Content from outside (email,
-- web, documents) and agents can only propose.
BEGIN;

-- A space-level object (no practice): the company's people, or background work for them.
CREATE OR REPLACE FUNCTION koala_memory_space_reader(target_space TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT target_space = NULLIF(current_setting('app.space_id', true), '')
    AND public.koala_practice_insider(target_space)
$$;

-- Readable memory: of a practice this context sees, or space-level for the company's people.
CREATE OR REPLACE FUNCTION koala_memory_readable(target_space TEXT, target_practice TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN target_practice IS NULL THEN public.koala_memory_space_reader(target_space)
    ELSE target_practice IN (SELECT public.koala_visible_practices()) END
$$;

CREATE OR REPLACE FUNCTION koala_memory_can_contribute(target_space TEXT, target_practice TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN target_practice IS NULL THEN public.koala_memory_space_reader(target_space)
    ELSE public.koala_practice_can_contribute(target_practice) END
$$;

-- An authorized person, asking in person: never an agent, a routine or the system.
CREATE OR REPLACE FUNCTION koala_memory_can_confirm(target_space TEXT, target_practice TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_practice_person_request() AND NOT public.app_rls_bypass()
    AND public.koala_memory_can_contribute(target_space, target_practice)
$$;

CREATE OR REPLACE FUNCTION koala_memory_can_revoke(target_space TEXT, target_practice TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_practice_person_request() AND NOT public.app_rls_bypass()
    AND CASE WHEN target_practice IS NULL THEN public.koala_practice_space_manager(target_space)
      ELSE public.koala_practice_can_manage(target_practice) END
$$;

CREATE TABLE IF NOT EXISTS koala_memory_facts (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "clientId" TEXT,
  "practiceId" TEXT,
  "botId" TEXT REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "userId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "memoryDocumentId" TEXT REFERENCES memory_documents(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "lineageId" TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  "supersedesId" TEXT REFERENCES koala_memory_facts(id) ON DELETE NO ACTION,
  -- What the fact is about, a stable key such as `contratto.durata`.
  subject TEXT NOT NULL CHECK (subject ~ '^[a-z0-9][a-z0-9._-]{0,199}$'),
  -- Sealed with the company key when content encryption is on.
  statement TEXT NOT NULL,
  value TEXT,
  "valueSha256" TEXT CHECK ("valueSha256" IS NULL OR "valueSha256" ~ '^[0-9a-f]{64}$'),
  "validFrom" TIMESTAMP(3),
  "validTo" TIMESTAMP(3),
  "learnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  origin TEXT NOT NULL CHECK (origin IN ('person', 'agent', 'external')),
  status TEXT NOT NULL CHECK (status IN ('proposed', 'confirmed', 'rejected', 'active', 'superseded', 'revoked')),
  "confirmedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "confirmedAt" TIMESTAMP(3),
  "activatedAt" TIMESTAMP(3),
  "rejectedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "rejectedAt" TIMESTAMP(3),
  "supersededById" TEXT REFERENCES koala_memory_facts(id) ON DELETE NO ACTION,
  "supersededAt" TIMESTAMP(3),
  "revokedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "revokedAt" TIMESTAMP(3),
  "revokedReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("lineageId", version),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ("validTo" IS NULL OR "validFrom" IS NULL OR "validTo" > "validFrom"),
  CHECK ((value IS NULL) = ("valueSha256" IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS koala_memory_facts_one_active ON koala_memory_facts("lineageId") WHERE status = 'active';
CREATE INDEX IF NOT EXISTS koala_memory_facts_practice_subject_idx ON koala_memory_facts("practiceId", subject, status);
CREATE INDEX IF NOT EXISTS koala_memory_facts_space_subject_idx ON koala_memory_facts("spaceId", subject) WHERE "practiceId" IS NULL;

CREATE TABLE IF NOT EXISTS koala_memory_fact_events (
  id TEXT PRIMARY KEY,
  "factId" TEXT NOT NULL REFERENCES koala_memory_facts(id) ON DELETE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  "practiceId" TEXT,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "byUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  "byPerson" BOOLEAN NOT NULL,
  "at" TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS koala_memory_fact_events_fact_idx ON koala_memory_fact_events("factId", "at");

CREATE TABLE IF NOT EXISTS koala_memory_conflicts (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "practiceId" TEXT,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "resolvedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "resolvedByFactId" TEXT REFERENCES koala_memory_facts(id) ON DELETE NO ACTION,
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ((status = 'resolved') = ("resolvedAt" IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS koala_memory_conflicts_one_open
  ON koala_memory_conflicts("spaceId", COALESCE("practiceId", ''), subject) WHERE status = 'open';
CREATE TABLE IF NOT EXISTS koala_memory_conflict_facts (
  "conflictId" TEXT NOT NULL REFERENCES koala_memory_conflicts(id) ON DELETE CASCADE,
  "factId" TEXT NOT NULL REFERENCES koala_memory_facts(id) ON DELETE CASCADE,
  "spaceId" TEXT NOT NULL,
  "practiceId" TEXT,
  PRIMARY KEY ("conflictId", "factId")
);

-- Summaries, fingerprints, links and lessons made from sources, facts or episodes.
CREATE TABLE IF NOT EXISTS koala_memory_derivations (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "practiceId" TEXT,
  "botId" TEXT REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "userId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('summary', 'fingerprint', 'link', 'lesson')),
  -- Sealed with the company key when content encryption is on.
  content TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokedReason" TEXT,
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_memory_derivations_practice_idx ON koala_memory_derivations("practiceId", kind);

-- The derivation table: what each memory object comes from. A revocation follows these links
-- from the revoked object to everything made from it. `cites` links are also the citations.
CREATE TABLE IF NOT EXISTS koala_memory_links (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "practiceId" TEXT,
  "parentKind" TEXT NOT NULL CHECK ("parentKind" IN ('source', 'version', 'passage', 'fact', 'derivation', 'episode')),
  "parentId" TEXT NOT NULL,
  "childKind" TEXT NOT NULL CHECK ("childKind" IN ('fact', 'derivation', 'episode')),
  "childId" TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('cites', 'derives')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("parentKind", "parentId", "childKind", "childId", role),
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS koala_memory_links_child_idx ON koala_memory_links("childKind", "childId");

-- Every memory row keeps the company, client and practice of what it belongs to.
CREATE OR REPLACE FUNCTION koala_memory_owner() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  row jsonb := to_jsonb(NEW);
  client TEXT;
BEGIN
  IF NEW."practiceId" IS NOT NULL THEN
    SELECT p."clientId" INTO client FROM public.koala_practices p
      WHERE p.id = NEW."practiceId" AND p."spaceId" = NEW."spaceId";
    IF client IS NULL THEN
      RAISE EXCEPTION 'koala memory: practice outside the company' USING ERRCODE = '23514';
    END IF;
    IF row ? 'clientId' AND row->>'clientId' IS NULL THEN
      NEW := jsonb_populate_record(NEW, jsonb_build_object('clientId', client));
    ELSIF row ? 'clientId' AND row->>'clientId' IS DISTINCT FROM client THEN
      RAISE EXCEPTION 'koala memory: client does not match the practice' USING ERRCODE = '23514';
    END IF;
  ELSIF row ? 'clientId' AND row->>'clientId' IS NOT NULL THEN
    RAISE EXCEPTION 'koala memory: a client needs its practice' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF row->'spaceId' IS DISTINCT FROM to_jsonb(OLD)->'spaceId'
      OR row->'practiceId' IS DISTINCT FROM to_jsonb(OLD)->'practiceId'
      OR row->'id' IS DISTINCT FROM to_jsonb(OLD)->'id' THEN
      RAISE EXCEPTION 'koala memory: owner columns are fixed' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['koala_memory_facts', 'koala_memory_conflicts', 'koala_memory_conflict_facts',
    'koala_memory_derivations', 'koala_memory_links'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS koala_memory_owner ON %I', t);
    EXECUTE format('CREATE TRIGGER koala_memory_owner BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION koala_memory_owner()', t);
  END LOOP;
END $$;

-- The life cycle of a fact, enforced for every caller, the system included.
CREATE OR REPLACE FUNCTION koala_memory_fact_lifecycle() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  lifecycle CONSTANT text[] := ARRAY['status', 'confirmedByUserId', 'confirmedAt', 'activatedAt',
    'rejectedByUserId', 'rejectedAt', 'supersededById', 'supersededAt', 'revokedByUserId', 'revokedAt',
    'revokedReason', 'botId', 'userId', 'memoryDocumentId'];
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  person BOOLEAN := public.koala_practice_person_request() AND NOT public.app_rls_bypass();
  move TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."learnedAt" := CURRENT_TIMESTAMP;
    NEW."confirmedAt" := NULL; NEW."activatedAt" := NULL; NEW."rejectedAt" := NULL;
    NEW."rejectedByUserId" := NULL; NEW."supersededById" := NULL; NEW."supersededAt" := NULL;
    NEW."revokedAt" := NULL; NEW."revokedByUserId" := NULL; NEW."revokedReason" := NULL;
    IF NEW.origin = 'person' AND NOT person THEN
      RAISE EXCEPTION 'koala memory: only a person may state a fact as a person' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'proposed' THEN
      NEW."confirmedByUserId" := NULL;
    ELSIF NEW.status = 'active' AND NEW.origin = 'person'
      AND public.koala_memory_can_confirm(NEW."spaceId", NEW."practiceId") AND NEW."confirmedByUserId" = actor THEN
      NEW."confirmedAt" := CURRENT_TIMESTAMP; NEW."activatedAt" := CURRENT_TIMESTAMP;
    ELSE
      RAISE EXCEPTION 'koala memory: a new fact starts as proposed' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  -- Agent, person and memory document only ever lose their value, when that row is deleted.
  IF (to_jsonb(NEW) - lifecycle) IS DISTINCT FROM (to_jsonb(OLD) - lifecycle)
    OR NEW."botId" IS DISTINCT FROM OLD."botId" AND NEW."botId" IS NOT NULL
    OR NEW."userId" IS DISTINCT FROM OLD."userId" AND NEW."userId" IS NOT NULL
    OR NEW."memoryDocumentId" IS DISTINCT FROM OLD."memoryDocumentId" AND NEW."memoryDocumentId" IS NOT NULL THEN
    RAISE EXCEPTION 'koala memory: what a fact says never changes; write a new version' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = OLD.status THEN
    IF (to_jsonb(NEW) - ARRAY['botId', 'userId', 'memoryDocumentId']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['botId', 'userId', 'memoryDocumentId']) THEN
      RAISE EXCEPTION 'koala memory: life cycle fields change only with the status' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  move := OLD.status || '>' || NEW.status;
  IF move IN ('proposed>confirmed', 'proposed>active', 'confirmed>active') THEN
    IF NOT public.koala_memory_can_confirm(NEW."spaceId", NEW."practiceId") THEN
      RAISE EXCEPTION 'koala memory: only an authorized person confirms a fact' USING ERRCODE = '23514';
    END IF;
    NEW."confirmedByUserId" := COALESCE(OLD."confirmedByUserId", actor);
    NEW."confirmedAt" := COALESCE(OLD."confirmedAt", CURRENT_TIMESTAMP);
    IF NEW.status = 'active' THEN NEW."activatedAt" := CURRENT_TIMESTAMP; END IF;
  ELSIF move IN ('proposed>rejected', 'confirmed>rejected') THEN
    IF NOT public.koala_memory_can_confirm(NEW."spaceId", NEW."practiceId") THEN
      RAISE EXCEPTION 'koala memory: only an authorized person rejects a fact' USING ERRCODE = '23514';
    END IF;
    NEW."rejectedByUserId" := actor; NEW."rejectedAt" := CURRENT_TIMESTAMP;
  ELSIF move = 'active>superseded' THEN
    IF NOT public.koala_memory_can_confirm(NEW."spaceId", NEW."practiceId") OR NEW."supersededById" IS NULL THEN
      RAISE EXCEPTION 'koala memory: only a confirmed newer fact supersedes one' USING ERRCODE = '23514';
    END IF;
    NEW."supersededAt" := CURRENT_TIMESTAMP;
  ELSIF NEW.status = 'revoked' AND OLD.status <> 'revoked' THEN
    IF NOT public.koala_memory_can_revoke(NEW."spaceId", NEW."practiceId") THEN
      RAISE EXCEPTION 'koala memory: only a person managing the practice revokes' USING ERRCODE = '23514';
    END IF;
    NEW."revokedByUserId" := actor; NEW."revokedAt" := CURRENT_TIMESTAMP;
  ELSE
    RAISE EXCEPTION 'koala memory: % is not a step of the life cycle', move USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_memory_fact_lifecycle ON koala_memory_facts;
CREATE TRIGGER koala_memory_fact_lifecycle BEFORE INSERT OR UPDATE ON koala_memory_facts
  FOR EACH ROW EXECUTE FUNCTION koala_memory_fact_lifecycle();

CREATE OR REPLACE FUNCTION koala_memory_fact_event() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.koala_memory_fact_events (id, "factId", "spaceId", "practiceId", "fromStatus", "toStatus", "byUserId", "byPerson")
    VALUES (gen_random_uuid()::text, NEW.id, NEW."spaceId", NEW."practiceId",
      CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
      NULLIF(current_setting('app.user_id', true), ''),
      public.koala_practice_person_request() AND NOT public.app_rls_bypass());
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_memory_fact_event ON koala_memory_facts;
CREATE TRIGGER koala_memory_fact_event AFTER INSERT OR UPDATE ON koala_memory_facts
  FOR EACH ROW EXECUTE FUNCTION koala_memory_fact_event();

-- Derivations and links are written once; only a revocation is ever added to a derivation.
CREATE OR REPLACE FUNCTION koala_memory_append_only() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'koala_memory_links'
    OR (to_jsonb(NEW) - ARRAY['revokedAt', 'revokedReason', 'botId', 'userId'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['revokedAt', 'revokedReason', 'botId', 'userId'])
    OR (to_jsonb(OLD)->>'revokedAt' IS NOT NULL AND to_jsonb(NEW)->>'revokedAt' IS DISTINCT FROM to_jsonb(OLD)->>'revokedAt') THEN
    RAISE EXCEPTION 'koala memory: % rows are append-only', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_memory_append_only ON koala_memory_derivations;
CREATE TRIGGER koala_memory_append_only BEFORE UPDATE ON koala_memory_derivations
  FOR EACH ROW EXECUTE FUNCTION koala_memory_append_only();
DROP TRIGGER IF EXISTS koala_memory_append_only ON koala_memory_links;
CREATE TRIGGER koala_memory_append_only BEFORE UPDATE ON koala_memory_links
  FOR EACH ROW EXECUTE FUNCTION koala_memory_append_only();

-- Revocation: the object and everything derived from it, transitively, leave every answer.
-- Rows stay, marked, for whoever decides retention later (owner and Jack): no row is deleted.
-- Returns what it marked. Episodes join in through the same links once blocco D exists.
CREATE OR REPLACE FUNCTION koala_memory_revoke(target_kind TEXT, target_id TEXT, reason TEXT)
RETURNS TABLE (kind TEXT, id TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  owner_space TEXT;
  owner_practice TEXT;
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  marked TEXT[];
BEGIN
  IF target_kind = 'source' THEN
    SELECT s."spaceId", s."practiceId" INTO owner_space, owner_practice FROM public.koala_sources s WHERE s.id = target_id;
  ELSIF target_kind = 'version' THEN
    SELECT v."spaceId", v."practiceId" INTO owner_space, owner_practice FROM public.koala_source_versions v WHERE v.id = target_id;
  ELSIF target_kind = 'fact' THEN
    SELECT f."spaceId", f."practiceId" INTO owner_space, owner_practice FROM public.koala_memory_facts f WHERE f.id = target_id;
  ELSIF target_kind = 'derivation' THEN
    SELECT d."spaceId", d."practiceId" INTO owner_space, owner_practice FROM public.koala_memory_derivations d WHERE d.id = target_id;
  ELSE
    RAISE EXCEPTION 'koala memory: % cannot be revoked here', target_kind USING ERRCODE = '22023';
  END IF;
  IF owner_space IS NULL OR owner_space IS DISTINCT FROM NULLIF(current_setting('app.space_id', true), '')
    OR NOT public.koala_memory_readable(owner_space, owner_practice)
    OR NOT public.koala_memory_can_revoke(owner_space, owner_practice) THEN
    RAISE EXCEPTION 'koala memory: not permitted' USING ERRCODE = '42501';
  END IF;
  WITH RECURSIVE roots(kind, id) AS (
    SELECT target_kind, target_id
    UNION ALL SELECT 'version', v.id FROM public.koala_source_versions v
      WHERE target_kind = 'source' AND v."sourceId" = target_id
  ), starts(kind, id) AS (
    SELECT * FROM roots
    UNION ALL SELECT 'passage', p.id FROM public.koala_source_passages p
      WHERE p."versionId" IN (SELECT r.id FROM roots r WHERE r.kind = 'version')
  ), tree(kind, id) AS (
    SELECT * FROM starts
    UNION SELECT l."childKind", l."childId" FROM public.koala_memory_links l
      JOIN tree t ON t.kind = l."parentKind" AND t.id = l."parentId"
      WHERE l."spaceId" = owner_space
  )
  SELECT array_agg(DISTINCT t.kind || ':' || t.id) INTO marked FROM tree t;
  UPDATE public.koala_sources s SET "revokedAt" = CURRENT_TIMESTAMP, "revokedByUserId" = actor, "revokedReason" = reason
    WHERE ('source:' || s.id) = ANY(marked) AND s."revokedAt" IS NULL;
  UPDATE public.koala_source_versions v SET "revokedAt" = CURRENT_TIMESTAMP, "revokedByUserId" = actor
    WHERE ('version:' || v.id) = ANY(marked) AND v."revokedAt" IS NULL;
  UPDATE public.koala_memory_facts f SET status = 'revoked', "revokedReason" = reason
    WHERE ('fact:' || f.id) = ANY(marked) AND f.status <> 'revoked' AND f."spaceId" = owner_space;
  UPDATE public.koala_memory_derivations d SET "revokedAt" = CURRENT_TIMESTAMP, "revokedReason" = reason
    WHERE ('derivation:' || d.id) = ANY(marked) AND d."revokedAt" IS NULL AND d."spaceId" = owner_space;
  IF to_regclass('public.koala_memory_episodes') IS NOT NULL THEN
    EXECUTE 'UPDATE public.koala_memory_episodes e SET "revokedAt" = CURRENT_TIMESTAMP, "revokedReason" = $1
      WHERE (''episode:'' || e.id) = ANY($2) AND e."revokedAt" IS NULL AND e."spaceId" = $3'
      USING reason, marked, owner_space;
  END IF;
  RETURN QUERY SELECT split_part(m, ':', 1), substr(m, strpos(m, ':') + 1) FROM unnest(marked) m ORDER BY 1, 2;
END $$;

ALTER TABLE koala_memory_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_memory_fact_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_memory_conflicts ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_memory_conflict_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_memory_derivations ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_memory_links ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['koala_memory_facts', 'koala_memory_fact_events', 'koala_memory_conflicts',
    'koala_memory_conflict_facts', 'koala_memory_derivations', 'koala_memory_links'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS koala_practice_system ON %I', t);
    EXECUTE format('CREATE POLICY koala_practice_system ON %I USING ((SELECT app_rls_bypass()))', t);
    EXECUTE format('DROP POLICY IF EXISTS koala_practice_read ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS koala_practice_insert ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS koala_practice_update ON %I', t);
  END LOOP;
END $$;

-- Revoked facts and derivations leave every answer; the rows stay for the system.
CREATE POLICY koala_practice_read ON koala_memory_facts FOR SELECT
  USING (status <> 'revoked' AND koala_memory_readable("spaceId", "practiceId"));
CREATE POLICY koala_practice_insert ON koala_memory_facts FOR INSERT
  WITH CHECK (koala_memory_can_contribute("spaceId", "practiceId"));
CREATE POLICY koala_practice_update ON koala_memory_facts FOR UPDATE
  USING (koala_memory_readable("spaceId", "practiceId")) WITH CHECK (koala_memory_readable("spaceId", "practiceId"));

CREATE POLICY koala_practice_read ON koala_memory_fact_events FOR SELECT
  USING (koala_memory_readable("spaceId", "practiceId"));

CREATE POLICY koala_practice_read ON koala_memory_conflicts FOR SELECT
  USING (koala_memory_readable("spaceId", "practiceId"));
CREATE POLICY koala_practice_insert ON koala_memory_conflicts FOR INSERT
  WITH CHECK (status = 'open' AND koala_memory_can_contribute("spaceId", "practiceId"));
CREATE POLICY koala_practice_update ON koala_memory_conflicts FOR UPDATE
  USING (koala_memory_readable("spaceId", "practiceId"))
  WITH CHECK (koala_memory_can_confirm("spaceId", "practiceId")
    AND "resolvedByUserId" = NULLIF(current_setting('app.user_id', true), ''));

CREATE POLICY koala_practice_read ON koala_memory_conflict_facts FOR SELECT
  USING (koala_memory_readable("spaceId", "practiceId"));
CREATE POLICY koala_practice_insert ON koala_memory_conflict_facts FOR INSERT
  WITH CHECK (koala_memory_can_contribute("spaceId", "practiceId"));

CREATE POLICY koala_practice_read ON koala_memory_derivations FOR SELECT
  USING ("revokedAt" IS NULL AND koala_memory_readable("spaceId", "practiceId"));
CREATE POLICY koala_practice_insert ON koala_memory_derivations FOR INSERT
  WITH CHECK ("revokedAt" IS NULL AND koala_memory_can_contribute("spaceId", "practiceId"));

CREATE POLICY koala_practice_read ON koala_memory_links FOR SELECT
  USING (koala_memory_readable("spaceId", "practiceId"));
CREATE POLICY koala_practice_insert ON koala_memory_links FOR INSERT
  WITH CHECK (koala_memory_can_contribute("spaceId", "practiceId"));

-- Facts and derivations name an agent: the agent barrier applies to them as to any other row.
SELECT public.koala_refresh_barriers(ARRAY['koala_memory_facts', 'koala_memory_derivations']);

REVOKE ALL ON FUNCTION koala_memory_space_reader(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_memory_readable(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_memory_can_contribute(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_memory_can_confirm(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_memory_can_revoke(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_memory_revoke(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_memory_owner() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_memory_fact_lifecycle() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_memory_fact_event() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_memory_space_reader(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_memory_readable(TEXT, TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_memory_can_contribute(TEXT, TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_memory_can_confirm(TEXT, TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_memory_can_revoke(TEXT, TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_memory_revoke(TEXT, TEXT, TEXT) TO rakazo_app;
COMMIT;
