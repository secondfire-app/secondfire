-- Koala fork: the tenant base must not expand all thread policies inside every message plan.
-- Agent visibility, sharing, temporal visibility and writable access remain restrictive policies.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_space_threads() RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER ROWS 500 SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT id FROM public.threads
  WHERE "spaceId"=NULLIF(current_setting('app.space_id',true),'')
    AND (SELECT public.koala_company_role(NULLIF(current_setting('app.space_id',true),''))) IS NOT NULL
$$;
REVOKE ALL ON FUNCTION koala_chats_space_threads() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_space_threads() TO rakazo_app;
ALTER POLICY messages_tenant ON messages USING ("threadId" IN (SELECT koala_chats_space_threads()));
COMMIT;
