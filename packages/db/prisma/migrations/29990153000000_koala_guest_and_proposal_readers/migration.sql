BEGIN;
-- Guest status in either membership takes precedence even for a combined role.
CREATE OR REPLACE FUNCTION koala_level_visible(o text,k text,item text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
DECLARE
  ctx jsonb:=NULLIF(current_setting('app.koala_subject',true),'')::jsonb;
  s text:=COALESCE(ctx->>'spaceId',NULLIF(current_setting('app.space_id',true),''));
  actor text:=COALESCE(ctx->>'userId',NULLIF(current_setting('app.user_id',true),''));
BEGIN
  IF ctx IS NULL AND public.app_rls_bypass() THEN RETURN true; END IF;
  IF NOT public.app_rls_bypass() AND (s IS DISTINCT FROM NULLIF(current_setting('app.space_id',true),'') OR
    actor IS DISTINCT FROM NULLIF(current_setting('app.user_id',true),'')) THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.spaces sp JOIN public.space_members sm ON sm."spaceId"=sp.id AND sm."userId"=actor
    WHERE sp.id=s AND sp."organizationId"=o AND sp."deletingAt" IS NULL) THEN RETURN false; END IF;
  IF NOT public.koala_levels_internal_member(s,actor) AND
    (k<>'document' OR NOT public.koala_level_granted(s,k,item,actor)) THEN RETURN false; END IF;
  IF ctx->>'runId' IS NOT NULL THEN RETURN public.koala_level_run_granted(s,k,item,ctx->>'runId',ctx->>'botId',actor); END IF;
  IF ctx->>'botId' IS NOT NULL THEN RETURN public.koala_level_granted(s,k,item,actor) AND EXISTS (
    SELECT 1 FROM public.koala_level_grants g WHERE g."spaceId"=s AND g.kind=k AND g.resource=item
      AND g.recipient='agent' AND g.who=ctx->>'botId'); END IF;
  IF k='tool' AND EXISTS (SELECT 1 FROM public.koala_operational_delegations d
    WHERE d."organizationId"=o AND d.action='postiz_connect' AND d."serverId"=item AND d."userId"=actor
    AND d."revokedAt" IS NULL AND (d."expiresAt" IS NULL OR d."expiresAt">clock_timestamp())
    AND public.koala_levels_internal_member(s,actor)) THEN RETURN true; END IF;
  RETURN EXISTS (SELECT 1 FROM public.member m WHERE m."organizationId"=o AND m."userId"=actor AND
    regexp_split_to_array(m.role,'\s*,\s*') && ARRAY['admin','owner']) OR public.koala_level_granted(s,k,item,actor);
END $$;
-- A signed worker acting for a person keeps that person's pending-proposal audience.
CREATE POLICY koala_unpublished_reader ON koala_procedure_versions AS RESTRICTIVE FOR SELECT USING (
  status<>'proposed' OR "runId" IS NOT NULL OR NULLIF(current_setting('app.koala_subject',true),'') IS NULL OR (
    NULLIF(current_setting('app.koala_subject',true),'')::jsonb->>'runId' IS NULL
    AND ("byUserId"=NULLIF(current_setting('app.koala_subject',true),'')::jsonb->>'userId'
      OR "ownerUserId"=NULLIF(current_setting('app.koala_subject',true),'')::jsonb->>'userId'
      OR (NULLIF(current_setting('app.koala_subject',true),'')::jsonb->>'botId' IS NULL AND
        (("organizationId" IS NOT NULL AND koala_procedure_organization_manager("organizationId"))
         OR ("spaceId" IS NOT NULL AND koala_approval_person("spaceId") AND
           koala_space_manager_user("spaceId",NULLIF(current_setting('app.koala_subject',true),'')::jsonb->>'userId')))))
  )
);
COMMIT;
