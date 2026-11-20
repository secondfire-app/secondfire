-- Koala fork, livelli di riservatezza (decisioni di Jack del 20/11/2026, riportate dall'owner).
-- Three levels in this order: pubblico < privato < riservato. They replace the phase-1 class
-- «non classificato» (the C0-C3 plan is dropped). A document of unknown level is privato.
-- The person who uploads a document chooses its level; the uploader, the owner and the company
-- administrators change it later, and every choice or change is an event with name and time.
-- A model call carries the highest level of what it sends; Koala Gateway writes it in its log.
-- The rule per level (providers admitted, «solo server in Europa») is a table per space that
-- only the owner and the administrators change; today every level admits every provider.
--
-- Rows changed: koala_model_decisions."dataClass" = 'non classificato' becomes 'privato' (the
-- level of an unknown document). Nothing is deleted. Rows added: three rules per existing space,
-- all «ammesso». Read-only preview: artifacts/koala-manager/memoria-livelli/anteprima.sql.
BEGIN;

-- Rank of a level; anything unknown ranks as privato.
CREATE OR REPLACE FUNCTION koala_data_level_rank(level TEXT) RETURNS INTEGER
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE level WHEN 'pubblico' THEN 0 WHEN 'riservato' THEN 2 ELSE 1 END
$$;
CREATE OR REPLACE FUNCTION koala_data_level_of_rank(rank INTEGER) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE rank WHEN 0 THEN 'pubblico' WHEN 2 THEN 'riservato' ELSE 'privato' END
$$;

-- 1. The gateway's log: the class becomes a level.
UPDATE koala_model_decisions SET "dataClass" = 'privato' WHERE "dataClass" = 'non classificato';
ALTER TABLE koala_model_decisions ALTER COLUMN "dataClass" SET DEFAULT 'privato';
ALTER TABLE koala_model_decisions DROP CONSTRAINT IF EXISTS koala_model_decisions_level;
ALTER TABLE koala_model_decisions ADD CONSTRAINT koala_model_decisions_level
  CHECK ("dataClass" IN ('pubblico', 'privato', 'riservato'));

-- 2. The level of a file: an uploaded file, a chat attachment or the file of a practice source.
-- No row: nobody chose it, the file is privato.
CREATE TABLE IF NOT EXISTS koala_artifact_levels (
  "artifactId" TEXT PRIMARY KEY REFERENCES artifacts(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('pubblico', 'privato', 'riservato')),
  -- The person who uploaded the file and chose its level; null when it came without one.
  "uploadedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS koala_artifact_levels_space_idx ON koala_artifact_levels("spaceId");

-- Every choice and change: who, when, from what to what. Written only by the trigger below.
CREATE TABLE IF NOT EXISTS koala_artifact_level_events (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "artifactId" TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE ON UPDATE CASCADE,
  -- Null on the choice made at upload.
  "fromLevel" TEXT CHECK ("fromLevel" IN ('pubblico', 'privato', 'riservato')),
  "toLevel" TEXT NOT NULL CHECK ("toLevel" IN ('pubblico', 'privato', 'riservato')),
  "actorUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  -- Kept so the event still names who changed it after that account goes.
  "actorName" TEXT NOT NULL CHECK (char_length("actorName") BETWEEN 1 AND 200),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS koala_artifact_level_events_file_idx
  ON koala_artifact_level_events("artifactId", "createdAt");

-- The file is one this request may see: through the files' own barriers, or as the file of a
-- source of a practice it sees. Runs as the caller, so the callers' policies apply.
CREATE OR REPLACE FUNCTION koala_level_artifact_visible(target TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.artifacts a WHERE a.id = target)
    OR EXISTS (SELECT 1 FROM public.koala_source_versions v WHERE v."artifactId" = target)
$$;

-- The person who uploaded the file: the person who brought a source, or the uploader of a file
-- no agent made. Null when no person did.
CREATE OR REPLACE FUNCTION koala_level_artifact_uploader(target TEXT) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(
    (SELECT v."broughtByUserId" FROM public.koala_source_versions v
      WHERE v."artifactId" = target AND v.origin = 'person' LIMIT 1),
    (SELECT a."userId" FROM public.artifacts a
      WHERE a.id = target AND a."runId" IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.koala_source_versions v WHERE v."artifactId" = target)))
$$;

-- Space and uploader never move; the space is the file's own.
CREATE OR REPLACE FUNCTION koala_artifact_levels_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  file_space TEXT;
BEGIN
  SELECT a."spaceId" INTO file_space FROM public.artifacts a WHERE a.id = NEW."artifactId";
  IF file_space IS NULL OR file_space <> NEW."spaceId" THEN
    RAISE EXCEPTION 'koala level: the file is not of this space' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."artifactId" <> OLD."artifactId" OR NEW."spaceId" <> OLD."spaceId"
      OR NEW."uploadedByUserId" IS DISTINCT FROM OLD."uploadedByUserId" THEN
      RAISE EXCEPTION 'koala level: only the level changes' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW."updatedAt" := CURRENT_TIMESTAMP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_artifact_levels_guard ON koala_artifact_levels;
CREATE TRIGGER koala_artifact_levels_guard BEFORE INSERT OR UPDATE ON koala_artifact_levels
  FOR EACH ROW EXECUTE FUNCTION koala_artifact_levels_guard();

-- The event: the person of the request, by name. A change by the system names the system.
CREATE OR REPLACE FUNCTION koala_artifact_levels_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor TEXT := NULLIF(current_setting('app.user_id', true), '');
  actor_name TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.level = OLD.level THEN RETURN NULL; END IF;
  IF actor IS NOT NULL AND NOT public.app_rls_bypass() THEN
    SELECT NULLIF(btrim(u.name), '') INTO actor_name FROM public."user" u WHERE u.id = actor;
  ELSE
    actor := NULL;
  END IF;
  INSERT INTO public.koala_artifact_level_events
    ("spaceId", "artifactId", "fromLevel", "toLevel", "actorUserId", "actorName")
  VALUES (NEW."spaceId", NEW."artifactId", CASE WHEN TG_OP = 'UPDATE' THEN OLD.level END, NEW.level,
    actor, left(COALESCE(actor_name, CASE WHEN actor IS NULL THEN 'Sistema' ELSE 'Persona' END), 200));
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_artifact_levels_event ON koala_artifact_levels;
CREATE TRIGGER koala_artifact_levels_event AFTER INSERT OR UPDATE ON koala_artifact_levels
  FOR EACH ROW EXECUTE FUNCTION koala_artifact_levels_event();

ALTER TABLE koala_artifact_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_artifact_level_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS koala_artifact_levels_system ON koala_artifact_levels;
CREATE POLICY koala_artifact_levels_system ON koala_artifact_levels USING ((SELECT app_rls_bypass()));
-- Read: whoever sees the file, in its space.
DROP POLICY IF EXISTS koala_artifact_levels_read ON koala_artifact_levels;
CREATE POLICY koala_artifact_levels_read ON koala_artifact_levels FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND koala_level_artifact_visible("artifactId")
);
-- Choose: a person in person, on a file they see; as its uploader, or as owner or administrator.
DROP POLICY IF EXISTS koala_artifact_levels_insert ON koala_artifact_levels;
CREATE POLICY koala_artifact_levels_insert ON koala_artifact_levels FOR INSERT WITH CHECK (
  koala_approval_person("spaceId") AND koala_level_artifact_visible("artifactId")
  AND (("uploadedByUserId" = NULLIF(current_setting('app.user_id', true), '')
        AND koala_level_artifact_uploader("artifactId") = "uploadedByUserId")
    OR ("uploadedByUserId" IS NULL
        AND koala_space_manager_user("spaceId", NULLIF(current_setting('app.user_id', true), ''))))
);
-- Change: a person in person, on a file they see; its uploader, or owner or administrator.
DROP POLICY IF EXISTS koala_artifact_levels_update ON koala_artifact_levels;
CREATE POLICY koala_artifact_levels_update ON koala_artifact_levels FOR UPDATE USING (
  koala_approval_person("spaceId") AND koala_level_artifact_visible("artifactId")
  AND ("uploadedByUserId" = NULLIF(current_setting('app.user_id', true), '')
    OR koala_space_manager_user("spaceId", NULLIF(current_setting('app.user_id', true), '')))
) WITH CHECK (koala_approval_person("spaceId"));
DROP POLICY IF EXISTS koala_artifact_levels_delete ON koala_artifact_levels;
CREATE POLICY koala_artifact_levels_delete ON koala_artifact_levels AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

DROP POLICY IF EXISTS koala_artifact_level_events_system ON koala_artifact_level_events;
CREATE POLICY koala_artifact_level_events_system ON koala_artifact_level_events
  USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_artifact_level_events_read ON koala_artifact_level_events;
CREATE POLICY koala_artifact_level_events_read ON koala_artifact_level_events FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND koala_level_artifact_visible("artifactId")
);
DROP POLICY IF EXISTS koala_artifact_level_events_write ON koala_artifact_level_events;
CREATE POLICY koala_artifact_level_events_write ON koala_artifact_level_events AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_artifact_level_events_update ON koala_artifact_level_events;
CREATE POLICY koala_artifact_level_events_update ON koala_artifact_level_events AS RESTRICTIVE FOR UPDATE
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_artifact_level_events_delete ON koala_artifact_level_events;
CREATE POLICY koala_artifact_level_events_delete ON koala_artifact_level_events AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

-- 3. The rule per level, per space. providers NULL: every provider Koala Gateway already admits.
CREATE TABLE IF NOT EXISTS koala_level_rules (
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('pubblico', 'privato', 'riservato')),
  providers TEXT[] CHECK (providers IS NULL OR (cardinality(providers) <= 64
    AND array_position(providers, NULL) IS NULL)),
  "euOnly" BOOLEAN NOT NULL DEFAULT false,
  "updatedByUserId" TEXT REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("spaceId", level)
);

-- Every space has its three rules, «ammesso» until the owner and Jack decide.
CREATE OR REPLACE FUNCTION koala_level_rules_for_space() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO public.koala_level_rules ("spaceId", level)
  SELECT NEW.id, l.level FROM (VALUES ('pubblico'), ('privato'), ('riservato')) AS l(level)
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS koala_level_rules_for_space ON spaces;
CREATE TRIGGER koala_level_rules_for_space AFTER INSERT ON spaces
  FOR EACH ROW EXECUTE FUNCTION koala_level_rules_for_space();
INSERT INTO koala_level_rules ("spaceId", level)
SELECT s.id, l.level FROM spaces s CROSS JOIN (VALUES ('pubblico'), ('privato'), ('riservato')) AS l(level)
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION koala_level_rules_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."spaceId" <> OLD."spaceId" OR NEW.level <> OLD.level THEN
    RAISE EXCEPTION 'koala level rule: space and level never move' USING ERRCODE = '42501';
  END IF;
  NEW."updatedAt" := CURRENT_TIMESTAMP;
  NEW."updatedByUserId" := NULLIF(current_setting('app.user_id', true), '');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS koala_level_rules_stamp ON koala_level_rules;
CREATE TRIGGER koala_level_rules_stamp BEFORE UPDATE ON koala_level_rules
  FOR EACH ROW EXECUTE FUNCTION koala_level_rules_stamp();

ALTER TABLE koala_level_rules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_level_rules_system ON koala_level_rules;
CREATE POLICY koala_level_rules_system ON koala_level_rules USING ((SELECT app_rls_bypass()));
-- Read: the people of the space.
DROP POLICY IF EXISTS koala_level_rules_read ON koala_level_rules;
CREATE POLICY koala_level_rules_read ON koala_level_rules FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND EXISTS (SELECT 1 FROM space_members m WHERE m."spaceId" = koala_level_rules."spaceId"
    AND m."userId" = NULLIF(current_setting('app.user_id', true), ''))
);
-- Change: only the owner and the company administrators, in person.
DROP POLICY IF EXISTS koala_level_rules_update ON koala_level_rules;
CREATE POLICY koala_level_rules_update ON koala_level_rules FOR UPDATE USING (
  koala_approval_person("spaceId")
  AND koala_space_manager_user("spaceId", NULLIF(current_setting('app.user_id', true), ''))
) WITH CHECK (
  koala_approval_person("spaceId")
  AND koala_space_manager_user("spaceId", NULLIF(current_setting('app.user_id', true), ''))
);
DROP POLICY IF EXISTS koala_level_rules_insert ON koala_level_rules;
CREATE POLICY koala_level_rules_insert ON koala_level_rules AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_level_rules_delete ON koala_level_rules;
CREATE POLICY koala_level_rules_delete ON koala_level_rules AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

-- 4. The level a run reached through its tools (another chat's history and files). Raised
-- only, by the worker. The level of a call is the highest of this, of the files of its chat and
-- of the runs that delegated it, never below privato.
CREATE TABLE IF NOT EXISTS koala_run_levels (
  "runId" TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "spaceId" TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('pubblico', 'privato', 'riservato')),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE koala_run_levels ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS koala_run_levels_system ON koala_run_levels;
CREATE POLICY koala_run_levels_system ON koala_run_levels USING ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_run_levels_read ON koala_run_levels;
CREATE POLICY koala_run_levels_read ON koala_run_levels FOR SELECT USING (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND koala_company_role("spaceId") IN ('owner', 'companyAdmin')
);
DROP POLICY IF EXISTS koala_run_levels_write ON koala_run_levels;
CREATE POLICY koala_run_levels_write ON koala_run_levels AS RESTRICTIVE FOR INSERT
  WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_run_levels_update ON koala_run_levels;
CREATE POLICY koala_run_levels_update ON koala_run_levels AS RESTRICTIVE FOR UPDATE
  USING ((SELECT app_rls_bypass())) WITH CHECK ((SELECT app_rls_bypass()));
DROP POLICY IF EXISTS koala_run_levels_delete ON koala_run_levels;
CREATE POLICY koala_run_levels_delete ON koala_run_levels AS RESTRICTIVE FOR DELETE
  USING ((SELECT app_rls_bypass()));

-- The level of a call a run makes: never below privato (its chat is not labelled), the files of
-- its chat and of the chats of the runs that delegated it, and what the runs of those chats
-- reached through their tools.
CREATE OR REPLACE FUNCTION koala_run_data_level(target_run TEXT) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH RECURSIVE chain AS (
    SELECT r.id, r."threadId", r."delegatedFromRunId", r."spaceId", 0 AS depth
      FROM public.runs r WHERE r.id = target_run
    UNION ALL
    SELECT parent.id, parent."threadId", parent."delegatedFromRunId", parent."spaceId", chain.depth + 1
      FROM public.runs parent JOIN chain ON parent.id = chain."delegatedFromRunId"
      WHERE chain.depth < 16 AND parent."spaceId" = chain."spaceId"
  ), ranks AS (
    SELECT 1 AS rank
    UNION ALL
    SELECT public.koala_data_level_rank(l.level) FROM chain c
      JOIN public.koala_chats_artifacts ca ON ca."threadId" = c."threadId"
      JOIN public.koala_artifact_levels l ON l."artifactId" = ca."artifactId" AND l."spaceId" = c."spaceId"
    UNION ALL
    SELECT public.koala_data_level_rank(rl.level) FROM chain c
      JOIN public.runs r ON r."spaceId" = c."spaceId" AND (r.id = c.id OR r."threadId" = c."threadId")
      JOIN public.koala_run_levels rl ON rl."runId" = r.id
  )
  SELECT public.koala_data_level_of_rank(max(rank)) FROM ranks
$$;

-- Raises the level a run reached; never lowers it.
CREATE OR REPLACE FUNCTION koala_run_level_raise(target_run TEXT, reached TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  run_space TEXT;
BEGIN
  IF NOT public.app_rls_bypass() THEN
    RAISE EXCEPTION 'koala level: only the worker raises a run level' USING ERRCODE = '42501';
  END IF;
  SELECT r."spaceId" INTO run_space FROM public.runs r WHERE r.id = target_run;
  IF run_space IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.koala_run_levels ("runId", "spaceId", level)
  VALUES (target_run, run_space, public.koala_data_level_of_rank(public.koala_data_level_rank(reached)))
  ON CONFLICT ("runId") DO UPDATE SET level = public.koala_data_level_of_rank(GREATEST(
      public.koala_data_level_rank(koala_run_levels.level), public.koala_data_level_rank(EXCLUDED.level))),
    "updatedAt" = CURRENT_TIMESTAMP;
  RETURN public.koala_run_data_level(target_run);
END $$;

-- Owner-rights functions run only for the application's login (and the triggers).
REVOKE ALL ON FUNCTION koala_level_artifact_uploader(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_artifact_levels_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_artifact_levels_event() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_level_rules_for_space() FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_run_data_level(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION koala_run_level_raise(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_data_level_rank(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_data_level_of_rank(INTEGER) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_level_artifact_visible(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_level_artifact_uploader(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_run_data_level(TEXT) TO rakazo_app;
GRANT EXECUTE ON FUNCTION koala_run_level_raise(TEXT, TEXT) TO rakazo_app;

SELECT public.koala_refresh_barriers(ARRAY['koala_run_levels']);
COMMIT;
