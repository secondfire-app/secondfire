-- Koala fork: uploads have no run yet, so their chat binding must be enforced independently.
BEGIN;
CREATE OR REPLACE FUNCTION koala_chats_can_read_message(target_message TEXT,target_user TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.messages m JOIN public.threads t ON t.id=m."threadId"
    JOIN public.koala_chats_access_rows(target_user) a ON a.thread_id=m."threadId"
    WHERE m.id=target_message AND (a.full_history OR m."createdAt">=public.koala_chats_privacy_since(t."spaceId",target_user)))
$$;
CREATE OR REPLACE FUNCTION koala_chats_can_read_artifact(target_artifact TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.artifacts a WHERE a.id=target_artifact
    AND a."spaceId"=NULLIF(current_setting('app.space_id',true),'')
    AND public.koala_company_role(a."spaceId") IS NOT NULL
    AND (NOT EXISTS (SELECT 1 FROM public.koala_chats_artifacts c WHERE c."artifactId"=a.id)
      OR EXISTS (SELECT 1 FROM public.koala_chats_artifacts c JOIN public.koala_chats_access_rows() r ON r.thread_id=c."threadId"
        WHERE c."artifactId"=a.id AND (r.full_history OR (
          c."createdAt">=public.koala_chats_privacy_since(a."spaceId")
          AND (c."messageId" IS NULL OR public.koala_chats_can_read_message(c."messageId")))))))
$$;
REVOKE ALL ON FUNCTION koala_chats_can_read_message(TEXT,TEXT),koala_chats_can_read_artifact(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_chats_can_read_message(TEXT,TEXT),koala_chats_can_read_artifact(TEXT) TO rakazo_app;
DROP POLICY IF EXISTS koala_chats_visibility ON artifacts;
CREATE POLICY koala_chats_visibility ON artifacts AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR (SELECT koala_chats_can_read_artifact(id)));
COMMIT;
