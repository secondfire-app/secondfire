-- Koala fork, memoria fase 2, blocco D: episodes of a practice. A decision, an action or an
-- outcome, written as a short record with its sources, never a transcript. They start from the
-- action log (external_effects) and the memory receipts (koala_memory_receipts) of today; those
-- rows are read, never changed. Additive: one new table, its triggers and policies.
BEGIN;

CREATE TABLE IF NOT EXISTS koala_memory_episodes (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "clientId" TEXT,
  "practiceId" TEXT NOT NULL,
  "botId" TEXT REFERENCES bots(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "userId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  -- The run whose action it records: the chat barriers apply through it.
  "runId" TEXT REFERENCES runs(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "externalEffectId" TEXT REFERENCES external_effects(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "receiptId" TEXT REFERENCES koala_memory_receipts(id) ON DELETE SET NULL ON UPDATE CASCADE,
  -- The decision or action an outcome answers.
  "outcomeOfId" TEXT REFERENCES koala_memory_episodes(id) ON DELETE NO ACTION,
  kind TEXT NOT NULL CHECK (kind IN ('decision', 'action', 'outcome')),
  -- Sealed with the company key when content encryption is on.
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "learnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  origin TEXT NOT NULL CHECK (origin IN ('person', 'agent')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokedReason" TEXT,
  FOREIGN KEY ("spaceId", "practiceId") REFERENCES koala_practices("spaceId", id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (kind = 'outcome' OR "outcomeOfId" IS NULL)
);
CREATE INDEX IF NOT EXISTS koala_memory_episodes_practice_idx ON koala_memory_episodes("practiceId", "occurredAt");
CREATE UNIQUE INDEX IF NOT EXISTS koala_memory_episodes_effect_key
  ON koala_memory_episodes("practiceId", "externalEffectId", kind) WHERE "externalEffectId" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS koala_memory_episodes_receipt_key
  ON koala_memory_episodes("practiceId", "receiptId") WHERE "receiptId" IS NOT NULL;

-- The client comes from the practice; owner columns never move.
DROP TRIGGER IF EXISTS koala_memory_owner ON koala_memory_episodes;
CREATE TRIGGER koala_memory_owner BEFORE INSERT OR UPDATE ON koala_memory_episodes
  FOR EACH ROW EXECUTE FUNCTION koala_memory_owner();

-- What happened is written once. Only a revocation, and the loss of a deleted reference, follow.
CREATE OR REPLACE FUNCTION koala_memory_episode_fixed() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  movable CONSTANT text[] := ARRAY['revokedAt', 'revokedReason', 'botId', 'userId', 'runId',
    'externalEffectId', 'receiptId'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."learnedAt" := CURRENT_TIMESTAMP;
    NEW."revokedAt" := NULL;
    NEW."revokedReason" := NULL;
    IF NEW.origin = 'person' AND NOT (public.koala_practice_person_request() AND NOT public.app_rls_bypass()) THEN
      RAISE EXCEPTION 'koala memory: only a person may record as a person' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - movable) IS DISTINCT FROM (to_jsonb(OLD) - movable)
    OR (NEW."botId" IS DISTINCT FROM OLD."botId" AND NEW."botId" IS NOT NULL)
    OR (NEW."userId" IS DISTINCT FROM OLD."userId" AND NEW."userId" IS NOT NULL)
    OR (NEW."runId" IS DISTINCT FROM OLD."runId" AND NEW."runId" IS NOT NULL)
    OR (NEW."externalEffectId" IS DISTINCT FROM OLD."externalEffectId" AND NEW."externalEffectId" IS NOT NULL)
    OR (NEW."receiptId" IS DISTINCT FROM OLD."receiptId" AND NEW."receiptId" IS NOT NULL)
    OR (OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt") THEN
    RAISE EXCEPTION 'koala memory: an episode is written once' USING ERRCODE = '23514';
  END IF;
  IF NEW."revokedAt" IS NOT NULL AND OLD."revokedAt" IS NULL
    AND NOT public.koala_memory_can_revoke(NEW."spaceId", NEW."practiceId") THEN
    RAISE EXCEPTION 'koala memory: only a person managing the practice revokes' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_memory_episode_fixed ON koala_memory_episodes;
CREATE TRIGGER koala_memory_episode_fixed BEFORE INSERT OR UPDATE ON koala_memory_episodes
  FOR EACH ROW EXECUTE FUNCTION koala_memory_episode_fixed();

ALTER TABLE koala_memory_episodes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_practice_system ON koala_memory_episodes;
CREATE POLICY koala_practice_system ON koala_memory_episodes USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_practice_read ON koala_memory_episodes;
CREATE POLICY koala_practice_read ON koala_memory_episodes FOR SELECT
  USING ("revokedAt" IS NULL AND koala_memory_readable("spaceId", "practiceId"));
DROP POLICY IF EXISTS koala_practice_insert ON koala_memory_episodes;
CREATE POLICY koala_practice_insert ON koala_memory_episodes FOR INSERT
  WITH CHECK ("revokedAt" IS NULL AND koala_memory_can_contribute("spaceId", "practiceId"));

-- An episode names an agent and a run: the agent and chat barriers apply to it.
SELECT public.koala_refresh_barriers(ARRAY['koala_memory_episodes']);

-- Revocation now reaches episodes directly as well as through the links.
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
  ELSIF target_kind = 'episode' THEN
    SELECT e."spaceId", e."practiceId" INTO owner_space, owner_practice FROM public.koala_memory_episodes e WHERE e.id = target_id;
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
  UPDATE public.koala_memory_episodes e SET "revokedAt" = CURRENT_TIMESTAMP, "revokedReason" = reason
    WHERE ('episode:' || e.id) = ANY(marked) AND e."revokedAt" IS NULL AND e."spaceId" = owner_space;
  RETURN QUERY SELECT split_part(m, ':', 1), substr(m, strpos(m, ':') + 1) FROM unnest(marked) m ORDER BY 1, 2;
END $$;
REVOKE ALL ON FUNCTION koala_memory_revoke(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_memory_revoke(TEXT, TEXT, TEXT) TO rakazo_app;
REVOKE ALL ON FUNCTION koala_memory_episode_fixed() FROM PUBLIC;
COMMIT;
