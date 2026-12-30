-- Preserve access before ON DELETE SET NULL loses the routine. Live Space, bot and thread access
-- is still required. Old readers can keep using the nullable foreign key.
DO $migration$
BEGIN
  SET LOCAL search_path = pg_catalog, public, pg_temp;
  SET LOCAL lock_timeout = '5s';

  -- NULL = no known routine. Empty = shared. A single ID restricts the result to that member.
  ALTER TABLE public.runs ADD COLUMN "secondfireRoutineAudience" text[];

  CREATE FUNCTION public.secondfire_keep_routine_audience() RETURNS trigger
    LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $body$
  DECLARE
    audience text[];
  BEGIN
    -- Match routineActorVisibleWhere while the routine and its original conversation still exist.
    IF OLD."memberUserId" IS NOT NULL THEN
      audience := ARRAY[OLD."memberUserId"];
    ELSIF EXISTS (
      SELECT 1 FROM public.bots
      WHERE id = OLD."botId" AND "spaceId" = OLD."spaceId" AND "conversationMode" = 'shared'
    ) OR EXISTS (
      SELECT 1 FROM public.threads
      WHERE id = OLD."threadId" AND "spaceId" = OLD."spaceId" AND "groupId" IS NOT NULL
    ) THEN
      audience := ARRAY[]::text[];
    ELSE
      audience := ARRAY[OLD."userId"];
    END IF;

    -- Fold the FK change into this update so each retained run is written just once.
    UPDATE public.runs SET "secondfireRoutineAudience" = audience, "routineId" = NULL
    WHERE "routineId" = OLD.id AND "spaceId" = OLD."spaceId" AND "botId" = OLD."botId";
    RETURN OLD;
  END
  $body$;
  REVOKE EXECUTE ON FUNCTION public.secondfire_keep_routine_audience() FROM PUBLIC;

  CREATE TRIGGER secondfire_keep_routine_audience BEFORE DELETE ON public.routines
    FOR EACH ROW EXECUTE FUNCTION public.secondfire_keep_routine_audience();
END
$migration$;
