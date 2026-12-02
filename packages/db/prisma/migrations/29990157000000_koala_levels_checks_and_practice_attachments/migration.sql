BEGIN;
-- Check the signed key once per query. A proposal also checks its exact office and readers.
ALTER POLICY koala_revision_read ON koala_permission_revisions USING ((SELECT app_rls_bypass()));
ALTER POLICY koala_access_visibility ON koala_installation_proposals
  USING ((SELECT app_rls_bypass()) AND koala_installation_subject("spaceId","userId","botId","runId"));

-- The external accountant has no office membership. The practice chat authorizes only an
-- attachment posted in this practice, while the invitation and source version are both live.
CREATE FUNCTION koala_consultant_chat_file(practice text, version_id text)
RETURNS TABLE ("storageKey" text, "fileName" text, "mimeType" text, sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH actor AS (
    SELECT NULLIF(current_setting('app.user_id',true),'') AS person,
           NULLIF(current_setting('app.space_id',true),'') AS office,
           NULLIF(current_setting('app.koala_subject',true),'')::jsonb AS subject
  )
  SELECT a."storageKey",v."fileName",v."mimeType",v.sha256
  FROM public.koala_source_versions v JOIN public.artifacts a ON a.id=v."artifactId" AND a."spaceId"=v."spaceId"
  CROSS JOIN actor
  WHERE v.id=version_id AND v."practiceId"=practice AND v."spaceId"=actor.office
    AND actor.person IS NOT NULL AND COALESCE(actor.subject->>'userId',actor.person)=actor.person
    AND actor.subject->>'botId' IS NULL AND actor.subject->>'runId' IS NULL
    AND public.koala_practice_chat_consultant(practice)
    AND v.id IN (SELECT public.koala_source_readable_versions())
    AND EXISTS (SELECT 1 FROM public.koala_practice_messages m WHERE m."spaceId"=v."spaceId"
      AND m."practiceId"=practice AND m."sourceVersionId"=v.id)
    AND (NOT EXISTS (SELECT 1 FROM public.koala_level_resources r WHERE r."spaceId"=v."spaceId" AND r.kind='document' AND r.resource=a.id)
      OR EXISTS (SELECT 1 FROM public.koala_level_grants g WHERE g."spaceId"=v."spaceId" AND g.kind='document'
        AND g.resource=a.id AND g.recipient='person' AND g.who=actor.person))
$$;
REVOKE ALL ON FUNCTION koala_consultant_chat_file(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_consultant_chat_file(text,text) TO rakazo_app;
COMMIT;
