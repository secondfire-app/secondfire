BEGIN;

-- The grant is scoped to the agent's space even when a system task writes it.
CREATE FUNCTION koala_pilot_model_agent_space() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.bots b WHERE b.id = NEW.bot_id AND b."spaceId" = NEW.space_id
  ) THEN
    RAISE foreign_key_violation USING MESSAGE = 'The model grant and agent belong to different spaces';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION koala_pilot_model_agent_space() FROM PUBLIC;
CREATE TRIGGER koala_pilot_model_agent_space
  BEFORE INSERT OR UPDATE ON koala_pilot_agents
  FOR EACH ROW EXECUTE FUNCTION koala_pilot_model_agent_space();

COMMIT;
