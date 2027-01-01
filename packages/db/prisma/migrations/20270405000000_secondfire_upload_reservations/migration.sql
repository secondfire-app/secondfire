-- SECONDFIRE: upload-quota
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.artifact_upload_parts ADD COLUMN "writingUntil" TIMESTAMP(3);

CREATE FUNCTION public.secondfire_open_upload_bytes() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(sum("size"), 0)
  FROM public.artifact_upload_parts
  WHERE "userId" = nullif(current_setting('app.user_id', true), '')
    AND ("expiresAt" > statement_timestamp() OR "writingUntil" > statement_timestamp())
$$;

REVOKE ALL ON FUNCTION public.secondfire_open_upload_bytes() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'rakazo_app') THEN
    GRANT EXECUTE ON FUNCTION public.secondfire_open_upload_bytes() TO rakazo_app;
  END IF;
END
$$;

COMMIT;
