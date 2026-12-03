BEGIN;

CREATE OR REPLACE FUNCTION public.app_organization_item(organization_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.spaces s
    WHERE s.id = NULLIF(current_setting('app.space_id', true), '')
      AND s."organizationId" = organization_id
      AND s."deletingAt" IS NULL
      AND public.koala_levels_internal_member(s.id, NULLIF(current_setting('app.user_id', true), ''))
  )
$$;

CREATE POLICY koala_org_add ON secrets AS RESTRICTIVE FOR INSERT WITH CHECK (
  "organizationId" IS NULL OR (SELECT app_rls_bypass())
  OR koala_procedure_organization_manager("organizationId")
);
CREATE POLICY koala_org_change ON secrets AS RESTRICTIVE FOR UPDATE USING (
  "organizationId" IS NULL OR (SELECT app_rls_bypass())
  OR koala_procedure_organization_manager("organizationId")
) WITH CHECK (
  "organizationId" IS NULL OR (SELECT app_rls_bypass())
  OR koala_procedure_organization_manager("organizationId")
);
CREATE POLICY koala_org_remove ON secrets AS RESTRICTIVE FOR DELETE USING (
  "organizationId" IS NULL OR (SELECT app_rls_bypass())
  OR koala_procedure_organization_manager("organizationId")
);

COMMIT;
