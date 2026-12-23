BEGIN;

CREATE OR REPLACE FUNCTION koala_stage_arkbrain_event_purge(
  target_space text, target_thread text, target_bot text, target_generation integer
) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE connection record;
BEGIN
  -- Serialize staging with activation so one of these transactions schedules the purge.
  SELECT c.organization_id, c.status INTO connection
  FROM public.koala_organization_memory_connections c
  JOIN public.spaces s ON s."organizationId" = c.organization_id
  WHERE s.id = target_space
  FOR SHARE OF c;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  INSERT INTO public.koala_arkbrain_event_purges
    (organization_id, space_id, thread_id, bot_id, generation)
  VALUES (connection.organization_id, target_space, target_thread, target_bot, target_generation)
  ON CONFLICT DO NOTHING;
  IF FOUND AND connection.status = 'active' THEN
    PERFORM public.koala_queue_memory_sync(connection.organization_id, 90);
    PERFORM pg_notify('rakazo_events', json_build_object('topic', 'koala.memory.sync', 'payload', connection.organization_id)::text);
  END IF;
END;
$$;

CREATE FUNCTION koala_resume_arkbrain_event_purges() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT FROM public.koala_arkbrain_event_purges WHERE organization_id = NEW.organization_id
  ) THEN
    PERFORM public.koala_queue_memory_sync(NEW.organization_id, 90);
    PERFORM pg_notify('rakazo_events', json_build_object('topic', 'koala.memory.sync', 'payload', NEW.organization_id)::text);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER koala_resume_arkbrain_event_purges
AFTER UPDATE OF status ON koala_organization_memory_connections
FOR EACH ROW WHEN (OLD.status <> 'active' AND NEW.status = 'active')
EXECUTE FUNCTION koala_resume_arkbrain_event_purges();

COMMIT;
