-- A space invitation does not qualify its guest for a company appointment.
BEGIN;
CREATE FUNCTION koala_require_internal_appointment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME='koala_access_team_members' AND NOT (to_jsonb(NEW)->>'isLeader')::boolean THEN
    RETURN NEW;
  END IF;
  PERFORM m.id FROM public.member m JOIN public.space_members sm
    ON sm."organizationId"=m."organizationId" AND sm."userId"=m."userId"
    WHERE sm."spaceId"=NEW."spaceId" AND sm."userId"=NEW."userId"
      AND 'guest' <> ALL(regexp_split_to_array(sm.role,'\s*,\s*'))
      AND 'guest' <> ALL(regexp_split_to_array(m.role,'\s*,\s*'))
    FOR SHARE OF m,sm;
  IF NOT FOUND THEN RAISE EXCEPTION 'koala_appointment_internal_required' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION koala_require_internal_appointment() FROM PUBLIC;
CREATE TRIGGER koala_internal_appointment BEFORE INSERT OR UPDATE ON koala_company_admins
  FOR EACH ROW EXECUTE FUNCTION koala_require_internal_appointment();
CREATE TRIGGER koala_internal_appointment BEFORE INSERT OR UPDATE ON koala_access_team_members
  FOR EACH ROW EXECUTE FUNCTION koala_require_internal_appointment();

-- Remove the actual appointment so joining the company later cannot revive it.
-- The audit row also addresses a durable notice to each current company owner.
CREATE FUNCTION koala_suspend_guest_appointments(office text, person text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH admins AS (
    DELETE FROM public.koala_company_admins a WHERE a."spaceId"=office AND a."userId"=person
      AND NOT public.koala_chat_internal_recipient(office,person)
    RETURNING 'companyAdmin'::text AS role,NULL::text AS team
  ), leaders AS (
    UPDATE public.koala_access_team_members t SET "isLeader"=false
    WHERE t."spaceId"=office AND t."userId"=person AND t."isLeader"
      AND NOT public.koala_chat_internal_recipient(office,person)
    RETURNING 'teamLeader'::text AS role,t."teamId" AS team
  ), removed AS (SELECT * FROM admins UNION ALL SELECT * FROM leaders)
  INSERT INTO public.audit_events(id,"organizationId","spaceId","spaceName","actorType",action,"targetType","targetId","targetLabel",outcome,metadata)
    SELECT gen_random_uuid()::text,s."organizationId",s.id,s.name,'system','access.guest_appointment_suspended',
      'user',person,u.name,'success',jsonb_build_object('role',r.role,'teamId',r.team,'teamName',t.name,
        'owners',ARRAY(SELECT m."userId" FROM public.member m WHERE m."organizationId"=s."organizationId"
          AND 'owner'=ANY(regexp_split_to_array(m.role,'\s*,\s*'))
          AND 'guest'<>ALL(regexp_split_to_array(m.role,'\s*,\s*'))))
    FROM removed r JOIN public.spaces s ON s.id=office JOIN public."user" u ON u.id=person
    LEFT JOIN public.koala_access_teams t ON t.id=r.team AND t."spaceId"=office
$$;
REVOKE ALL ON FUNCTION koala_suspend_guest_appointments(text,text) FROM PUBLIC;
SELECT koala_suspend_guest_appointments(x."spaceId",x."userId") FROM (
  SELECT "spaceId","userId" FROM koala_company_admins
  UNION SELECT "spaceId","userId" FROM koala_access_team_members WHERE "isLeader"
) x WHERE NOT koala_chat_internal_recipient(x."spaceId",x."userId");

CREATE FUNCTION koala_end_guest_appointments() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF 'guest'=ANY(regexp_split_to_array(NEW.role,'\s*,\s*')) THEN
    PERFORM public.koala_suspend_guest_appointments(sm."spaceId",NEW."userId")
      FROM public.space_members sm WHERE sm."organizationId"=NEW."organizationId" AND sm."userId"=NEW."userId"
      AND (TG_TABLE_NAME='member' OR sm."spaceId"=to_jsonb(NEW)->>'spaceId');
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION koala_end_guest_appointments() FROM PUBLIC;
CREATE TRIGGER koala_end_guest_appointments AFTER UPDATE OF role ON member
  FOR EACH ROW EXECUTE FUNCTION koala_end_guest_appointments();
CREATE TRIGGER koala_end_guest_appointments AFTER UPDATE OF role ON space_members
  FOR EACH ROW EXECUTE FUNCTION koala_end_guest_appointments();
-- Only addressed owners who still belong to this company can read or acknowledge a notice.
CREATE FUNCTION koala_guest_appointment_notices()
RETURNS TABLE(id text,person text,role text,team text,office text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT e.id,COALESCE(e."targetLabel",'Ospite'),e.metadata->>'role',e.metadata->>'teamName',e."spaceName"
  FROM public.audit_events e JOIN public.spaces s ON s."organizationId"=e."organizationId"
  JOIN public.space_members sm ON sm."spaceId"=s.id AND sm."userId"=NULLIF(current_setting('app.user_id',true),'')
  JOIN public.member m ON m."organizationId"=s."organizationId" AND m."userId"=sm."userId"
  WHERE s.id=NULLIF(current_setting('app.space_id',true),'') AND e.action='access.guest_appointment_suspended'
    AND e.metadata->'owners' ? m."userId" AND 'owner'=ANY(regexp_split_to_array(m.role,'\s*,\s*'))
    AND public.koala_chat_internal_recipient(s.id,m."userId") AND NOT EXISTS (
      SELECT 1 FROM public.audit_events a WHERE a.id='guest-role-notice:'||md5(jsonb_build_array(e.id,m."userId")::text))
  ORDER BY e."createdAt",e.id
$$;
CREATE FUNCTION koala_ack_guest_appointment(event_id text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  INSERT INTO public.audit_events(id,"organizationId","spaceId","actorType","actorId",action,"targetType","targetId",outcome)
  SELECT 'guest-role-notice:'||md5(jsonb_build_array(e.id,NULLIF(current_setting('app.user_id',true),''))::text),
    e."organizationId",e."spaceId",'user',NULLIF(current_setting('app.user_id',true),''),
    'access.guest_appointment_notice_read','audit_event',e.id,'success'
  FROM public.audit_events e JOIN public.koala_guest_appointment_notices() n ON n.id=e.id WHERE n.id=event_id
  ON CONFLICT(id) DO NOTHING
$$;
REVOKE ALL ON FUNCTION koala_guest_appointment_notices(),koala_ack_guest_appointment(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_guest_appointment_notices(),koala_ack_guest_appointment(text) TO rakazo_app;
COMMIT;
