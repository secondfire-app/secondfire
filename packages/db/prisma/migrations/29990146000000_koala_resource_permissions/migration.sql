-- Koala: a resource has separate human and agent recipients in each office.
BEGIN;
CREATE TABLE koala_level_resources (
  "spaceId" text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('app','tool','install','skill','model','site','folder','document')),
  resource text NOT NULL CHECK (length(resource) BETWEEN 1 AND 512),
  PRIMARY KEY ("spaceId",kind,resource)
);
CREATE TABLE koala_level_grants (
  "spaceId" text NOT NULL,
  kind text NOT NULL,
  resource text NOT NULL,
  recipient text NOT NULL CHECK (recipient IN ('internal','person','team','agent')),
  who text NOT NULL CHECK ((recipient='internal')=(who='*')),
  PRIMARY KEY ("spaceId",kind,resource,recipient,who),
  FOREIGN KEY ("spaceId",kind,resource) REFERENCES koala_level_resources ON DELETE CASCADE
);
ALTER TABLE koala_level_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE koala_level_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_resources_system ON koala_level_resources USING ((SELECT app_rls_bypass()));
CREATE POLICY koala_grants_system ON koala_level_grants USING ((SELECT app_rls_bypass()));
GRANT SELECT, INSERT, UPDATE, DELETE ON koala_level_resources,koala_level_grants TO rakazo_app;

CREATE FUNCTION koala_level_granted(s text,k text,item text,person text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS (
   SELECT 1 FROM public.space_members sm JOIN public.member m ON sm."organizationId"=m."organizationId" AND sm."userId"=m."userId"
   JOIN public.koala_level_grants g ON g."spaceId"=sm."spaceId" AND g.kind=k AND g.resource=item
   WHERE sm."spaceId"=s AND sm."userId"=person AND CASE
     WHEN 'guest'=ANY(regexp_split_to_array(m.role||','||sm.role,'\s*,\s*')) THEN
       k='document' AND g.recipient='person' AND g.who=person
     ELSE (g.recipient='internal' OR (g.recipient='person' AND g.who=person)
       OR (g.recipient='team' AND EXISTS (SELECT 1 FROM public.koala_access_team_members tm
         WHERE tm."spaceId"=s AND tm."teamId"=g.who AND tm."userId"=person))) END)
$$;
-- Conservative audience for jobs that run as a tenant too. Future-only readers can receive the next answer.
CREATE FUNCTION koala_level_run_granted(s text,k text,item text,r_id text,active_bot text,actor text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp SET jit=off AS $$
 WITH RECURSIVE chain AS (
   SELECT r.id,r."botId",r."userId",r."threadId",r."delegatedFromRunId",ARRAY[r.id] AS path
   FROM public.runs r WHERE r.id=r_id AND r."spaceId"=s AND r."userId"=actor AND r."botId"=active_bot
   UNION ALL SELECT p.id,p."botId",p."userId",p."threadId",p."delegatedFromRunId",c.path||p.id
   FROM chain c JOIN public.runs p ON p.id=c."delegatedFromRunId" AND p."spaceId"=s
   WHERE cardinality(c.path)<16 AND NOT p.id=ANY(c.path)
 ), recipients AS (
   SELECT c.id,sm."userId" FROM chain c JOIN public.space_members sm ON sm."spaceId"=s
   LEFT JOIN public.koala_chats kc ON kc."threadId"=c."threadId" AND kc.kind='personal'
   WHERE kc."threadId" IS NULL OR kc."ownerUserId"=sm."userId" OR (NOT EXISTS (
     SELECT 1 FROM public.koala_chats_exits e WHERE e."threadId"=c."threadId" AND e."userId"=sm."userId")
     AND EXISTS (SELECT 1 FROM public.koala_chats_shares sh WHERE sh."threadId"=c."threadId" AND (
     sh.recipient='everyone' OR sh."userId"=sm."userId" OR EXISTS (
       SELECT 1 FROM public.koala_access_team_members tm WHERE tm."spaceId"=s AND tm."teamId"=sh."teamId" AND tm."userId"=sm."userId"))))
 )
 SELECT EXISTS (SELECT 1 FROM chain WHERE "delegatedFromRunId" IS NULL) AND NOT EXISTS (
   SELECT 1 FROM chain c WHERE NOT public.koala_level_granted(s,k,item,c."userId") OR
     NOT EXISTS (SELECT 1 FROM public.koala_level_grants g WHERE g."spaceId"=s AND g.kind=k AND g.resource=item
       AND g.recipient='agent' AND g.who=c."botId") OR
     NOT EXISTS (SELECT 1 FROM recipients a WHERE a.id=c.id AND a."userId"=c."userId")
 ) AND NOT EXISTS (SELECT 1 FROM recipients a WHERE NOT public.koala_level_granted(s,k,item,a."userId"))
$$;
CREATE FUNCTION koala_level_visible(o text,k text,item text)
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

REVOKE ALL ON FUNCTION koala_level_granted(text,text,text,text),koala_level_run_granted(text,text,text,text,text,text),
  koala_level_visible(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_level_visible(text,text,text) TO rakazo_app;

-- Only office administrators see the assignment catalogue. The SECURITY DEFINER reads item
-- metadata before any grant exists (in particular the names of installable organization tools).
CREATE FUNCTION koala_level_catalog(s text)
RETURNS TABLE(kind text,resource text,label text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 WITH office AS (SELECT sp.id,sp."organizationId" AS org FROM public.spaces sp WHERE sp.id=s AND
   (public.app_rls_bypass() OR (sp.id=NULLIF(current_setting('app.space_id',true),'') AND public.app_manage_organization_item(sp."organizationId"))))
 SELECT 'app',c.id,c."displayName" FROM office o JOIN public.connections c ON c."organizationId"=o.org AND c.status<>'revoked'
 UNION ALL SELECT 'tool',m.id,m.name FROM office o JOIN public.mcp_servers m ON m."organizationId"=o.org
 UNION ALL SELECT 'skill',sk.id,sk.name FROM office o JOIN public.agent_skills sk ON sk."organizationId"=o.org
 UNION ALL SELECT 'install',ci.id,ci.name FROM office o JOIN public.capability_installs ci ON ci."organizationId"=o.org
 UNION ALL SELECT 'model',mc.id,mc.label FROM office o JOIN public.organization_model_connections mc ON mc."organizationId"=o.org
 UNION ALL SELECT 'site',l.id,l.name FROM office o JOIN public.organization_logins l ON l."organizationId"=o.org
 UNION ALL SELECT 'folder',f.folder,f.folder FROM (SELECT DISTINCT mp.folder FROM office o JOIN public.koala_memory_pieces mp
   ON mp."spaceId"=s WHERE mp.deposit='foglio' AND mp.folder<>''
   UNION SELECT DISTINCT ff.folder FROM office o JOIN public.koala_access_memory_folders ff ON ff."spaceId"=o.id) f
 UNION ALL SELECT 'document',a.id,a.name FROM office o JOIN public.artifacts a ON a."spaceId"=o.id
   WHERE NOT EXISTS (SELECT 1 FROM public.koala_use_origins origin WHERE origin.kind='artifact' AND origin."itemId"=a.id AND origin."chatScoped")
   AND NOT EXISTS (SELECT 1 FROM public.koala_chats_artifacts ca WHERE ca."artifactId"=a.id)
$$;
REVOKE ALL ON FUNCTION koala_level_catalog(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_level_catalog(text) TO rakazo_app;
CREATE POLICY koala_level_app ON connections AS RESTRICTIVE FOR SELECT USING ("organizationId" IS NULL OR koala_level_visible("organizationId",'app',id));
CREATE POLICY koala_level_tool ON mcp_servers AS RESTRICTIVE FOR SELECT USING ("organizationId" IS NULL OR koala_level_visible("organizationId",'tool',id));
CREATE POLICY koala_level_skill ON agent_skills AS RESTRICTIVE FOR SELECT USING ("organizationId" IS NULL OR koala_level_visible("organizationId",'skill',id));
CREATE POLICY koala_level_install ON capability_installs AS RESTRICTIVE FOR SELECT USING ("organizationId" IS NULL OR koala_level_visible("organizationId",'install',id));
CREATE POLICY koala_level_model ON organization_model_connections AS RESTRICTIVE FOR SELECT USING (koala_level_visible("organizationId",'model',id));
CREATE POLICY koala_level_site ON organization_logins AS RESTRICTIVE FOR SELECT USING (koala_level_visible("organizationId",'site',id));
CREATE POLICY koala_level_versions ON koala_procedure_versions AS RESTRICTIVE FOR SELECT USING ("organizationId" IS NULL
  OR koala_level_visible("organizationId",'skill',"lineageId") OR ("byUserId"=NULLIF(current_setting('app.user_id',true),'') AND status='proposed'));
-- A credential inherits the resource it belongs to. No grant ever returns its value directly.
CREATE POLICY koala_level_server_secret ON secrets AS RESTRICTIVE FOR SELECT USING ("organizationId" IS NULL
  OR (NULLIF(current_setting('app.koala_subject',true),'') IS NULL AND app_rls_bypass())
  OR ((NULLIF(current_setting('app.koala_subject',true),'')::jsonb->>'botId') IS NULL AND app_manage_organization_item("organizationId"))
  OR EXISTS (SELECT 1 FROM mcp_servers s WHERE s."secretId"=secrets.id)
  OR EXISTS (SELECT 1 FROM connections c WHERE c."secretId"=secrets.id)
  OR EXISTS (SELECT 1 FROM capability_installs i WHERE i."secretId"=secrets.id));
-- The consultant's payer is authorized through the practice chat. Return only the one company
-- connection to the server-side resolver, in the tenant transaction that checks the practice.
CREATE FUNCTION koala_designated_practice_model(practice text)
RETURNS TABLE(id text,provider text,"modelId" text,label text,"secretId" text,ciphertext text,"supportsImages" boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT c.id,c.provider,c."modelId",c.label,c."secretId",c.ciphertext,c."supportsImages"
 FROM public.koala_practices p JOIN public.spaces s ON s.id=p."spaceId" AND s."deletingAt" IS NULL
 JOIN public.organization_model_connections c ON c."organizationId"=s."organizationId" AND c."forPractices"
 WHERE p.id=practice AND s.id=NULLIF(current_setting('app.space_id',true),'')
 AND p.id IN (SELECT public.koala_practice_chat_visible())
$$;
REVOKE ALL ON FUNCTION koala_designated_practice_model(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_designated_practice_model(text) TO rakazo_app;
-- Local documents and ordinary sheets retain their previous access until the administrator
-- reserves one. Guests always need a document grant naming them personally.
CREATE FUNCTION koala_level_local_visible(s text,k text,item text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
 ctx jsonb:=NULLIF(current_setting('app.koala_subject',true),'')::jsonb;
 actor text:=COALESCE(ctx->>'userId',NULLIF(current_setting('app.user_id',true),''));
 org text; entrusted boolean;
BEGIN
 IF ctx IS NULL AND public.app_rls_bypass() THEN RETURN true; END IF;
 IF s IS DISTINCT FROM COALESCE(ctx->>'spaceId',NULLIF(current_setting('app.space_id',true),'')) THEN RETURN false; END IF;
 SELECT "organizationId" INTO org FROM public.spaces WHERE id=s;
 SELECT EXISTS (SELECT 1 FROM public.koala_level_resources x WHERE x."spaceId"=s AND x.kind=k AND x.resource=item) INTO entrusted;
 IF entrusted THEN RETURN public.koala_level_visible(org,k,item); END IF;
 IF ctx->>'runId' IS NOT NULL THEN
   IF NOT EXISTS (SELECT 1 FROM public.runs r WHERE r.id=ctx->>'runId' AND r."userId"=actor
     AND r."botId"=ctx->>'botId' AND r."spaceId"=s) THEN RETURN false; END IF;
   RETURN NOT EXISTS (WITH RECURSIVE chain AS (
     SELECT r.id,r."threadId",r."delegatedFromRunId",ARRAY[r.id] AS path FROM public.runs r WHERE r.id=ctx->>'runId'
     UNION ALL SELECT p.id,p."threadId",p."delegatedFromRunId",c.path||p.id FROM chain c JOIN public.runs p
       ON p.id=c."delegatedFromRunId" AND p."spaceId"=s WHERE cardinality(c.path)<16 AND NOT p.id=ANY(c.path))
     SELECT 1 FROM chain c JOIN public.space_members sm ON sm."spaceId"=s
       JOIN public.member m ON m."organizationId"=sm."organizationId" AND m."userId"=sm."userId"
     WHERE (c."delegatedFromRunId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM chain p WHERE p.id=c."delegatedFromRunId"))
       OR ('guest'=ANY(regexp_split_to_array(m.role||','||sm.role,'\s*,\s*')) AND public.koala_can_read_thread(c."threadId",sm."userId")));
 END IF;
 RETURN public.koala_levels_internal_member(s,actor);
END $$;
REVOKE ALL ON FUNCTION koala_level_local_visible(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_level_local_visible(text,text,text) TO rakazo_app;
CREATE POLICY koala_document_audience ON artifacts AS RESTRICTIVE FOR SELECT USING (koala_level_local_visible("spaceId",'document',id));
CREATE POLICY koala_memory_index_audience ON koala_memory_pieces AS RESTRICTIVE FOR SELECT USING (
  koala_level_local_visible("spaceId",'folder',COALESCE(folder,'')));
CREATE OR REPLACE FUNCTION koala_can_see_memory_folder(target_space TEXT, target_folder TEXT, target_user TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE role TEXT:=public.koala_company_role(target_space,target_user);
BEGIN
 IF role IS NULL OR NOT public.koala_level_local_visible(target_space,'folder',lower(normalize(target_folder,NFC))) THEN RETURN false; END IF;
 IF role IN ('owner','companyAdmin') THEN RETURN true; END IF;
 RETURN NOT EXISTS (SELECT 1 FROM public.koala_access_memory_folders f WHERE f."spaceId"=target_space AND f.folder=lower(normalize(target_folder,NFC))
   AND (f."botId" IS NULL OR NOT COALESCE((public.koala_effective_bot_access(f."botId",target_user)->'boundaries'->>'memory')::boolean,false)));
END $$;
COMMIT;
