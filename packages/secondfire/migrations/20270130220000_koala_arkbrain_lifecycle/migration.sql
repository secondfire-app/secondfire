BEGIN;

ALTER TABLE koala_organization_memory_links
  ADD COLUMN human_key_reissue_started boolean NOT NULL DEFAULT false;

CREATE TABLE koala_arkbrain_space_seeds (
  space_id text PRIMARY KEY REFERENCES spaces (id) ON DELETE CASCADE,
  organization_id text NOT NULL REFERENCES koala_organization_memory_connections (organization_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL
);

CREATE TABLE koala_arkbrain_event_purges (
  organization_id text NOT NULL REFERENCES koala_organization_memory_connections (organization_id) ON DELETE CASCADE,
  space_id text NOT NULL,
  thread_id text NOT NULL,
  bot_id text NOT NULL,
  generation integer NOT NULL,
  PRIMARY KEY (organization_id, space_id, thread_id, bot_id, generation)
);

ALTER TABLE koala_arkbrain_space_seeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_arkbrain_event_purges ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_arkbrain_space_seeds_system ON koala_arkbrain_space_seeds USING ((SELECT app_rls_bypass()));
CREATE POLICY koala_arkbrain_event_purges_system ON koala_arkbrain_event_purges USING ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, DELETE ON koala_arkbrain_space_seeds, koala_arkbrain_event_purges TO rakazo_app;

CREATE FUNCTION koala_stage_arkbrain_space_seed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO public.koala_arkbrain_space_seeds (space_id, organization_id, created_at)
  SELECT NEW.id, c.organization_id, NEW."createdAt"
  FROM public.koala_organization_memory_connections c
  WHERE c.organization_id = NEW."organizationId" AND c.status <> 'off';
  RETURN NULL;
END;
$$;

CREATE TRIGGER koala_arkbrain_space_seed AFTER INSERT ON spaces
FOR EACH ROW EXECUTE FUNCTION koala_stage_arkbrain_space_seed();

CREATE FUNCTION koala_stage_arkbrain_event_purge(
  target_space text, target_thread text, target_bot text, target_generation integer
) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE org text;
BEGIN
  INSERT INTO public.koala_arkbrain_event_purges
    (organization_id, space_id, thread_id, bot_id, generation)
  SELECT c.organization_id, s.id, target_thread, target_bot, target_generation
  FROM public.koala_organization_memory_connections c JOIN public.spaces s ON s."organizationId" = c.organization_id
  WHERE s.id = target_space AND c.status = 'active'
  ON CONFLICT DO NOTHING
  RETURNING organization_id INTO org;
  IF FOUND THEN
    PERFORM public.koala_queue_memory_sync(org, 90);
    PERFORM pg_notify('rakazo_events', json_build_object('topic', 'koala.memory.sync', 'payload', org)::text);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION koala_stage_arkbrain_event_purge(text,text,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_stage_arkbrain_event_purge(text,text,text,integer) TO rakazo_app;

CREATE FUNCTION koala_stage_arkbrain_bot_purge() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.koala_stage_arkbrain_event_purge(OLD."spaceId", '', OLD.id, -1);
  RETURN OLD;
END;
$$;
CREATE TRIGGER koala_arkbrain_bot_purge BEFORE DELETE ON bots
FOR EACH ROW EXECUTE FUNCTION koala_stage_arkbrain_bot_purge();

SELECT koala_mark_memory_pending(organization_id)
FROM koala_organization_memory_connections WHERE status = 'active';

COMMIT;
