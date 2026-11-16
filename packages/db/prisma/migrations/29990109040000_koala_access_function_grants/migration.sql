-- Koala fork: owner-rights helpers are callable only by the restricted application role.
BEGIN;
DO $$
DECLARE fn RECORD;
BEGIN
  FOR fn IN SELECT p.oid::regprocedure AS signature FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prosecdef AND p.proname LIKE 'koala\_%'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', fn.signature);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='rakazo_app') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO rakazo_app', fn.signature);
    END IF;
  END LOOP;
END $$;
COMMIT;
