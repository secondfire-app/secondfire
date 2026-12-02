-- Koala: a claimed deletion must remove every stored object, even when its caller works in another space.
BEGIN;
CREATE FUNCTION koala_claimed_space_files(offices text[], claim text)
RETURNS TABLE("spaceId" text,"storageKey" text) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT public.app_rls_bypass() THEN RAISE EXCEPTION 'Signed deletion context required' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT a."spaceId",a."storageKey" FROM public.spaces s JOIN public.artifacts a ON a."spaceId"=s.id
    WHERE s.id=ANY(offices) AND s."deletionClaimId"=claim AND s."deletingAt" IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION koala_claimed_space_files(text[],text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_claimed_space_files(text[],text) TO rakazo_app;
COMMIT;
