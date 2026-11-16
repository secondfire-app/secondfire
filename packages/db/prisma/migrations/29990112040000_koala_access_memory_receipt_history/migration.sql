-- Koala fork: the same historical folder rule governs receipt names and authors.
BEGIN;
CREATE OR REPLACE FUNCTION koala_can_see_memory_receipt(target_space TEXT, target_bot TEXT, target_path TEXT, target_user TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.koala_can_see_memory_folder(target_space,split_part(target_path,'/',1),target_user)
    AND (target_bot IS NULL
      OR COALESCE((public.koala_effective_bot_access(target_bot,target_user)->'boundaries'->>'memory')::boolean,false)
      OR (public.koala_company_role(target_space,target_user) IN ('owner','companyAdmin')
        AND NOT EXISTS (SELECT 1 FROM public.bots b WHERE b.id=target_bot)))
$$;
REVOKE ALL ON FUNCTION koala_can_see_memory_receipt(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_can_see_memory_receipt(TEXT,TEXT,TEXT,TEXT) TO rakazo_app;
DROP POLICY IF EXISTS koala_access_visibility ON koala_memory_receipts;
CREATE POLICY koala_access_visibility ON koala_memory_receipts AS RESTRICTIVE USING (
  (SELECT app_rls_bypass()) OR (SELECT koala_can_see_memory_receipt("spaceId","botId",path))
);
COMMIT;
