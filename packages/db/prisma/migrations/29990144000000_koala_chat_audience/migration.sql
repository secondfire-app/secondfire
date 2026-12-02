-- Koala: a reply can use only the private sources all its recipients can read.
BEGIN;

CREATE FUNCTION koala_levels_audience(target_space text, target_thread text)
RETURNS TABLE(person text, internal boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
BEGIN
  IF NOT public.app_rls_bypass() THEN
    RAISE EXCEPTION 'Signed system context required' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
    WITH destination AS MATERIALIZED (
      SELECT t.id, c.kind = 'personal' AS personal
      FROM public.threads t LEFT JOIN public.koala_chats c ON c."threadId"=t.id
      WHERE t.id=target_thread AND t."spaceId"=target_space
    ), readers AS MATERIALIZED (
      SELECT r.user_id FROM destination d
      CROSS JOIN LATERAL public.koala_use_chat_readers(ARRAY[d.id]) r WHERE d.personal
    )
    SELECT sm."userId", 'guest' <> ALL(regexp_split_to_array(m.role, '\s*,\s*')) AND 'guest' <> ALL(regexp_split_to_array(sm.role, '\s*,\s*'))
    FROM destination d JOIN public.space_members sm ON sm."spaceId"=target_space
    JOIN public.member m ON m."organizationId"=sm."organizationId" AND m."userId"=sm."userId"
    WHERE CASE WHEN d.personal THEN sm."userId" IN (SELECT user_id FROM readers)
      ELSE public.koala_can_see_thread(d.id,sm."userId") END;
END $$;

CREATE FUNCTION koala_levels_private_sources(target_space text, actor text, target_thread text)
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
  WITH audience AS MATERIALIZED (SELECT * FROM public.koala_levels_audience(target_space,target_thread)),
  full_access AS MATERIALIZED (
    SELECT a.person, f.thread FROM audience a CROSS JOIN LATERAL public.koala_use_full_threads(a.person) f(thread)
  )
  SELECT f.thread FROM full_access f JOIN public.threads t ON t.id=f.thread AND t."spaceId"=target_space
  WHERE EXISTS (SELECT 1 FROM audience WHERE person=actor)
    AND NOT EXISTS (SELECT 1 FROM audience WHERE NOT internal)
  GROUP BY f.thread HAVING count(DISTINCT f.person)=(SELECT count(*) FROM audience)
$$;

CREATE FUNCTION koala_levels_internal_member(target_space text, target_user text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT (public.app_rls_bypass() OR (target_space=NULLIF(current_setting('app.space_id',true),'')
    AND target_user=NULLIF(current_setting('app.user_id',true),''))) AND EXISTS (
    SELECT 1 FROM public.space_members sm JOIN public.member m ON m."organizationId"=sm."organizationId"
    AND m."userId"=sm."userId" WHERE sm."spaceId"=target_space AND sm."userId"=target_user
    AND 'guest' <> ALL(regexp_split_to_array(sm.role, '\s*,\s*')) AND 'guest' <> ALL(regexp_split_to_array(m.role, '\s*,\s*')))
$$;
REVOKE ALL ON FUNCTION koala_levels_audience(text,text),koala_levels_private_sources(text,text,text),
  koala_levels_internal_member(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_levels_audience(text,text),koala_levels_private_sources(text,text,text),
  koala_levels_internal_member(text,text) TO rakazo_app;

CREATE POLICY koala_internal_memory ON memory_documents AS RESTRICTIVE FOR SELECT USING (
  (SELECT app_rls_bypass()) OR koala_levels_internal_member("spaceId",NULLIF(current_setting('app.user_id',true),''))
);
CREATE POLICY koala_internal_memory_history ON memory_revisions AS RESTRICTIVE FOR SELECT USING (
  (SELECT app_rls_bypass()) OR EXISTS (SELECT 1 FROM memory_documents d WHERE d.id="documentId")
);

-- Pending content without an originating run has no chat audience to inherit.
CREATE POLICY koala_pending_procedure_readers ON koala_procedure_versions AS RESTRICTIVE FOR SELECT USING (
  status<>'proposed' OR "runId" IS NOT NULL OR (SELECT app_rls_bypass())
  OR "byUserId"=NULLIF(current_setting('app.user_id',true),'')
  OR "ownerUserId"=NULLIF(current_setting('app.user_id',true),'')
  OR CASE WHEN "organizationId" IS NOT NULL THEN koala_procedure_organization_manager("organizationId")
    ELSE koala_approval_person("spaceId") AND koala_space_manager_user("spaceId",NULLIF(current_setting('app.user_id',true),'')) END
);
COMMIT;
