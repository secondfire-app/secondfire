-- Residui 0.3: protezioni ulteriori, senza riscrivere la storia delle migrazioni.
CREATE OR REPLACE FUNCTION private.guard_membership()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if tg_op = 'UPDATE' and (new.company_id <> old.company_id or new.user_id <> old.user_id) then
    raise exception 'Membership identity is immutable' using errcode = '42501';
  end if;
  -- Il blocco sulla riga azienda serializza anche rimozioni concorrenti di titolari.
  perform 1 from public.companies where company_id = old.company_id for update;
  if not found then return old; end if;
  if tg_op = 'UPDATE' and new.role = 'owner' and old.role <> 'owner' and auth.uid() is not null
    and private.company_role(old.company_id) is distinct from 'owner'::public.company_role then
    raise exception 'Only an owner can grant the owner role' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.role = 'member' and old.role <> 'member' and exists (
    select 1 from public.department_members
    where company_id = old.company_id and user_id = old.user_id and is_head) then
    raise exception 'Remove the department head assignment first' using errcode = 'KM003';
  end if;
  if tg_op = 'DELETE' and auth.uid() is not null and private.company_role(old.company_id) is distinct from 'owner'::public.company_role then
    perform 1 from public.departments d join public.department_members dm on dm.company_id=d.company_id and dm.department_id=d.id
      where dm.company_id=old.company_id and dm.user_id=old.user_id for update of d;
    if exists(select 1 from public.department_members dm join public.departments d on d.company_id=dm.company_id and d.id=dm.department_id
      where dm.company_id=old.company_id and dm.user_id=old.user_id and d.is_reserved) then
      raise exception 'Only the owner manages reserved departments' using errcode='KM005';
    end if;
  end if;
  if old.role = 'owner' then
    if private.company_role(old.company_id) = 'admin' then
      raise exception 'An admin cannot change an owner' using errcode = '42501';
    end if;
    if tg_op = 'DELETE' or new.role <> 'owner' then
      if (select count(*) from public.memberships where company_id = old.company_id and role = 'owner') <= 1 then
        raise exception 'The company must retain an owner';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.can_read_document_as(target_company uuid, target_document uuid, audience uuid[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select coalesce(cardinality(audience)>0,false)
    and exists(select 1 from public.documents where company_id=target_company and id=target_document)
    and not exists(select 1 from unnest(audience) person where person is null or
      not exists(select 1 from public.memberships m where m.company_id=target_company and m.user_id=person) or
      not (private.is_current_uploader(target_company,target_document,person)
        or exists(select 1 from public.document_access a where a.company_id=target_company and a.document_id=target_document
          and (a.kind='company' or a.user_id=person or exists(select 1 from public.department_members dm
            where dm.company_id=target_company and dm.department_id=a.department_id and dm.user_id=person)))));
$$;

-- Predicati interni per lavori di servizio: il diritto appartiene alla persona indicata.
CREATE FUNCTION private.can_write_document_as(target_company uuid,target_document uuid,person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select private.can_read_document_as(target_company,target_document,array[person]) and (
   private.is_current_uploader(target_company,target_document,person)
   or exists(select 1 from public.memberships where company_id=target_company and user_id=person and role='owner')
   or exists(select 1 from public.document_access a where a.company_id=target_company and a.document_id=target_document and a.access_level='write'
     and (a.kind='company' or a.user_id=person or exists(select 1 from public.department_members dm where dm.company_id=target_company and dm.department_id=a.department_id and dm.user_id=person))));
$$;
CREATE OR REPLACE FUNCTION private.can_read_document(target_company uuid,target_document uuid,audience uuid[] DEFAULT ARRAY[auth.uid()]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select private.is_member(target_company) and private.can_read_document_as(target_company,target_document,audience);
$$;
CREATE OR REPLACE FUNCTION private.can_write_document(target_company uuid,target_document uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ select private.can_write_document_as(target_company,target_document,auth.uid()); $$;
REVOKE ALL ON FUNCTION private.can_read_document_as(uuid,uuid,uuid[]),private.can_write_document_as(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.claim_document_processing(target_company uuid,target_version uuid,actor uuid,retrying boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare version public.document_versions; token uuid:=gen_random_uuid(); stale constant interval:=interval '10 minutes';
begin
  select * into version from public.document_versions where company_id=target_company and id=target_version for update;
  if not found or actor is null or retrying is null or not private.can_write_document_as(target_company,version.document_id,actor) then
    raise exception 'Write permission required' using errcode='42501';
  end if;
  if not retrying then
    if version.created_by is distinct from actor then raise exception 'Only the uploader starts the first attempt' using errcode='42501'; end if;
    if version.processing_status<>'pending' then raise exception 'Version is already processing or ready' using errcode='KD005'; end if;
  elsif not (version.processing_status='failed'
      or (version.processing_status='processing' and version.processing_claimed_at<now()-stale)
      or (version.processing_status='pending' and version.created_at<now()-stale)) then
    raise exception 'Version is already processing or ready' using errcode='KD005';
  end if;
  update public.document_versions set processing_status='processing',processing_token=token,processing_claimed_at=now(),failure_reason=null,processed_at=null
    where company_id=target_company and id=target_version;
  return token;
end;
$$;

CREATE FUNCTION private.heartbeat_document_processing(target_company uuid,target_version uuid,token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 update public.document_versions set processing_claimed_at=clock_timestamp()
 where company_id=target_company and id=target_version and processing_token=token and processing_status='processing';
 if not found then raise exception 'Processing claim lost' using errcode='KD005'; end if;
end;
$$;
CREATE FUNCTION public.heartbeat_document_processing(target_company uuid,target_version uuid,token uuid) RETURNS void
LANGUAGE sql SET search_path='' AS $$ select private.heartbeat_document_processing(target_company,target_version,token); $$;
REVOKE ALL ON FUNCTION private.heartbeat_document_processing(uuid,uuid,uuid),public.heartbeat_document_processing(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.heartbeat_document_processing(uuid,uuid,uuid),public.heartbeat_document_processing(uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION private.document_access_snapshot(target_company uuid,target_document uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select coalesce(jsonb_agg(jsonb_build_object('kind',a.kind,'access_level',a.access_level,'department_id',a.department_id,'user_id',a.user_id)
   || jsonb_strip_nulls(jsonb_build_object('department_name',d.name,'person_name',p.display_name)) order by a.kind,a.department_id,a.user_id),'[]')
 from public.document_access a left join public.departments d on d.company_id=a.company_id and d.id=a.department_id
 left join public.profiles p on p.id=a.user_id where a.company_id=target_company and a.document_id=target_document;
$$;
