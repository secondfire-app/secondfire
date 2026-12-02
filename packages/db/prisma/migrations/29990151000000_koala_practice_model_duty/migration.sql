BEGIN;

-- A practice-model delegate may designate a payer without receiving general access to it.
CREATE FUNCTION koala_practice_model_duty(office text, person text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT s."organizationId" FROM public.spaces s JOIN public.member m
    ON m."organizationId"=s."organizationId" AND m."userId"=person
  WHERE s.id=office AND s."deletingAt" IS NULL AND public.app_rls_bypass()
    AND (NULLIF(current_setting('app.koala_subject',true),'') IS NULL OR
      (NULLIF(current_setting('app.koala_subject',true),'')::jsonb @> jsonb_build_object('spaceId',office,'userId',person)
       AND NOT(NULLIF(current_setting('app.koala_subject',true),'')::jsonb ? 'botId')))
    AND public.koala_levels_internal_member(office,person)
    AND (regexp_split_to_array(m.role,'\s*,\s*') && ARRAY['owner','admin']
      OR EXISTS (SELECT 1 FROM public.koala_operational_delegations d
        WHERE d."organizationId"=s."organizationId" AND d."userId"=person AND d.action='practice_model'
          AND d."revokedAt" IS NULL AND (d."expiresAt" IS NULL OR d."expiresAt">clock_timestamp())))
$$;
CREATE FUNCTION koala_practice_model_options(office text,person text)
RETURNS TABLE(id text,label text,selected boolean) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c.id,c.label,c."forPractices" FROM public.organization_model_connections c
  WHERE c."organizationId"=public.koala_practice_model_duty(office,person) ORDER BY c.label,c.id
$$;
CREATE FUNCTION koala_choose_practice_model(office text,person text,choice text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE org text;
BEGIN
  -- The calling service takes the same organization lock as delegation, revocation and model writes.
  org:=public.koala_practice_model_duty(office,person);
  IF org IS NULL OR (choice IS NOT NULL AND NOT EXISTS
    (SELECT 1 FROM public.organization_model_connections WHERE id=choice AND "organizationId"=org))
  THEN RETURN false; END IF;
  UPDATE public.organization_model_connections SET "forPractices"=false
    WHERE "organizationId"=org AND "forPractices" AND id IS DISTINCT FROM choice;
  IF choice IS NOT NULL THEN
    UPDATE public.organization_model_connections SET "forPractices"=true WHERE id=choice AND "organizationId"=org;
    UPDATE public.organization SET "practiceModelNoticeAt"=NULL WHERE id=org;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION koala_practice_model_duty(text,text),koala_practice_model_options(text,text),
  koala_choose_practice_model(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_practice_model_options(text,text),koala_choose_practice_model(text,text,text) TO rakazo_app;

-- A practice reader can see which model pays. Only the server can obtain its encrypted credentials.
DROP FUNCTION koala_designated_practice_model(text);
CREATE FUNCTION koala_designated_practice_model(practice text)
RETURNS TABLE(id text,provider text,"modelId" text,label text,"supportsImages" boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c.id,c.provider,c."modelId",c.label,c."supportsImages" FROM public.koala_practices p
  JOIN public.spaces s ON s.id=p."spaceId" AND s."deletingAt" IS NULL
  JOIN public.organization_model_connections c ON c."organizationId"=s."organizationId" AND c."forPractices"
  WHERE p.id=practice AND s.id=NULLIF(current_setting('app.space_id',true),'')
    AND p.id IN (SELECT public.koala_practice_chat_visible())
$$;
CREATE FUNCTION koala_practice_model_material(office text,practice text,choice text)
RETURNS TABLE("secretId" text,ciphertext text) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c."secretId",c.ciphertext FROM public.koala_practices p
  JOIN public.spaces s ON s.id=p."spaceId" AND s."deletingAt" IS NULL
  JOIN public.organization_model_connections c ON c."organizationId"=s."organizationId" AND c."forPractices"
  WHERE public.app_rls_bypass() AND p.id=practice AND s.id=office AND c.id=choice
$$;
-- OAuth refresh for this one designated practice payer. The original reader is rechecked by the
-- server before it enters the transaction. Replacing the subscription meanwhile invalidates the update.
CREATE FUNCTION koala_lock_practice_model(office text,practice text,choice text)
RETURNS TABLE("secretId" text,ciphertext text) LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c."secretId",c.ciphertext FROM public.koala_practices p JOIN public.spaces s ON s.id=p."spaceId"
  JOIN public.organization_model_connections c ON c."organizationId"=s."organizationId" AND c."forPractices"
  WHERE public.app_rls_bypass() AND p.id=practice AND s.id=office AND s."deletingAt" IS NULL AND c.id=choice
  FOR UPDATE OF c
$$;
CREATE FUNCTION koala_rotate_practice_model(office text,practice text,choice text,previous text,replacement text,sealed text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH changed AS (
    UPDATE public.organization_model_connections c SET "secretId"=replacement,ciphertext=sealed
    FROM public.koala_practices p JOIN public.spaces s ON s.id=p."spaceId" AND s."deletingAt" IS NULL
    WHERE public.app_rls_bypass() AND p.id=practice AND s.id=office AND c."organizationId"=s."organizationId"
      AND c.id=choice AND c."forPractices" AND c."secretId"=previous RETURNING c.id
  ) SELECT EXISTS (SELECT 1 FROM changed)
$$;
REVOKE ALL ON FUNCTION koala_lock_practice_model(text,text,text),koala_rotate_practice_model(text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_lock_practice_model(text,text,text),koala_rotate_practice_model(text,text,text,text,text,text) TO rakazo_app;
REVOKE ALL ON FUNCTION koala_designated_practice_model(text),koala_practice_model_material(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_designated_practice_model(text),koala_practice_model_material(text,text,text) TO rakazo_app;
COMMIT;
