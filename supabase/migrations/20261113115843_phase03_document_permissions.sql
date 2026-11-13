-- Un solo predicato di lettura, riusabile con il pubblico completo di una stanza.
-- Nessuna copia dei permessi nei pezzi: ogni richiesta verifica appartenenze attuali.
CREATE FUNCTION private.can_read_document(target_company uuid, target_document uuid, audience uuid[] DEFAULT ARRAY[auth.uid()]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select private.is_member(target_company) and coalesce(cardinality(audience)>0,false)
    and exists(select 1 from public.documents where company_id=target_company and id=target_document)
    and not exists(select 1 from unnest(audience) person where person is null or
      not exists(select 1 from public.memberships m where m.company_id=target_company and m.user_id=person) or
      not (exists(select 1 from public.documents d where d.company_id=target_company and d.id=target_document and d.uploaded_by=person)
        or exists(select 1 from public.document_access a where a.company_id=target_company and a.document_id=target_document
          and (a.kind='company' or a.user_id=person or exists(select 1 from public.department_members dm
            where dm.company_id=target_company and dm.department_id=a.department_id and dm.user_id=person)))));
$$;
CREATE FUNCTION private.can_edit_document(target_company uuid, target_document uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select private.is_member(target_company) and exists(select 1 from public.documents where company_id=target_company and id=target_document
    and (uploaded_by=auth.uid() or private.company_role(target_company)='owner'));
$$;
CREATE FUNCTION private.can_write_document(target_company uuid, target_document uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select private.can_read_document(target_company,target_document) and
    (private.can_edit_document(target_company,target_document) or exists(select 1 from public.document_access a
      where a.company_id=target_company and a.document_id=target_document and a.access_level='write'
      and (a.kind='company' or a.user_id=auth.uid() or exists(select 1 from public.department_members dm
        where dm.company_id=target_company and dm.department_id=a.department_id and dm.user_id=auth.uid()))));
$$;
REVOKE ALL ON FUNCTION private.can_read_document(uuid,uuid,uuid[]), private.can_edit_document(uuid,uuid), private.can_write_document(uuid,uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION private.can_read_document(uuid,uuid,uuid[]), private.can_edit_document(uuid,uuid), private.can_write_document(uuid,uuid) TO authenticated;
CREATE FUNCTION public.document_permissions(target_company uuid, target_document uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
 select jsonb_build_object('read',private.can_read_document(target_company,target_document),
   'write',private.can_write_document(target_company,target_document),'manage',private.can_edit_document(target_company,target_document));
$$;
REVOKE ALL ON FUNCTION public.document_permissions(uuid,uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.document_permissions(uuid,uuid) TO authenticated;
CREATE POLICY documents_read ON public.documents FOR SELECT TO authenticated USING (
  private.can_read_document(company_id,id) OR private.company_role(company_id) IN ('owner','admin'));
CREATE POLICY document_versions_read ON public.document_versions FOR SELECT TO authenticated USING (private.can_read_document(company_id,document_id));
CREATE POLICY document_access_read ON public.document_access FOR SELECT TO authenticated USING (
  private.can_read_document(company_id,document_id) OR private.can_edit_document(company_id,document_id));
CREATE POLICY document_access_events_read ON public.document_access_events FOR SELECT TO authenticated USING (private.can_edit_document(company_id,document_id));
CREATE POLICY document_chunks_read ON public.document_chunks FOR SELECT TO authenticated USING (
  private.can_read_document(company_id,(select document_id from public.document_versions where id=version_id AND company_id=document_chunks.company_id)));
CREATE POLICY agent_documents_read ON public.agent_version_documents FOR SELECT TO authenticated USING (private.can_manage_agents(company_id));

CREATE FUNCTION private.set_document_access(target_company uuid,target_document uuid, entries jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare before_access jsonb;
begin
  perform 1 from public.documents where company_id=target_company and id=target_document for update;
  if not found or not private.can_edit_document(target_company,target_document) then raise exception 'Document access permission required' using errcode='42501'; end if;
  if jsonb_typeof(entries) <> 'array' or jsonb_array_length(entries)>100 then raise exception 'Invalid access list' using errcode='KD001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'access_level',access_level,'department_id',department_id,'user_id',user_id) order by kind,department_id,user_id),'[]') into before_access
    from public.document_access where company_id=target_company and document_id=target_document;
  delete from public.document_access where company_id=target_company and document_id=target_document;
  insert into public.document_access(company_id,document_id,kind,access_level,department_id,user_id)
    select target_company,target_document,e.kind,coalesce(e.access_level,'read'),e.department_id,e.user_id
    from jsonb_to_recordset(entries) e(kind text,access_level text,department_id uuid,user_id uuid);
  insert into public.document_access_events(company_id,document_id,changed_by,previous_access,next_access)
    values(target_company,target_document,auth.uid(),before_access,entries);
end;
$$;
CREATE FUNCTION public.set_document_access(target_company uuid,target_document uuid,entries jsonb) RETURNS void
LANGUAGE sql SET search_path = '' AS $$ select private.set_document_access(target_company,target_document,entries); $$;
CREATE FUNCTION private.set_document_status(target_company uuid,target_document uuid,new_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  if not private.can_edit_document(target_company,target_document) then raise exception 'Document permission required' using errcode='42501'; end if;
  update public.documents set status=new_status where company_id=target_company and id=target_document;
end;
$$;
CREATE FUNCTION public.set_document_status(target_company uuid,target_document uuid,new_status text) RETURNS void
LANGUAGE sql SET search_path = '' AS $$ select private.set_document_status(target_company,target_document,new_status); $$;
REVOKE ALL ON FUNCTION private.set_document_access(uuid,uuid,jsonb),public.set_document_access(uuid,uuid,jsonb),private.set_document_status(uuid,uuid,text),public.set_document_status(uuid,uuid,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION private.set_document_access(uuid,uuid,jsonb),public.set_document_access(uuid,uuid,jsonb),private.set_document_status(uuid,uuid,text),public.set_document_status(uuid,uuid,text) TO authenticated;

CREATE FUNCTION private.reserve_document_upload(target_company uuid,target_document uuid,file_name text,media_type text,byte_size integer,content_hash text,entries jsonb,expected_version integer) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare document_key uuid:=target_document; version_id uuid:=gen_random_uuid(); last_number integer;
begin
  if not private.is_member(target_company) then raise exception 'Membership required' using errcode='42501'; end if;
  if document_key is null then
    insert into public.documents(company_id,title,uploaded_by) values(target_company,file_name,auth.uid()) returning id into document_key;
    perform private.set_document_access(target_company,document_key,entries);
  end if;
  perform 1 from public.documents d where d.company_id=target_company and d.id=document_key and d.status='active' for update;
  if not found or not private.can_write_document(target_company,document_key) then raise exception 'Write permission required' using errcode='42501'; end if;
  select coalesce(max(v.version_number),0) into last_number from public.document_versions v where v.company_id=target_company and v.document_id=document_key;
  if expected_version is distinct from last_number then raise exception 'Document changed after reading' using errcode='KD002'; end if;
  if exists(select 1 from public.document_versions v where v.company_id=target_company and v.content_hash=$6) then
    raise exception 'Identical content already uploaded' using errcode='KD003';
  end if;
  insert into public.document_versions(id,company_id,document_id,version_number,storage_path,file_name,media_type,byte_size,content_hash,created_by)
    values(version_id,target_company,document_key,last_number+1,target_company::text||'/'||document_key::text||'/'||version_id::text,file_name,media_type,byte_size,content_hash,auth.uid());
  return version_id;
exception when unique_violation then raise exception 'Identical content already uploaded' using errcode='KD003';
end;
$$;
CREATE FUNCTION public.reserve_document_upload(target_company uuid,target_document uuid,file_name text,media_type text,byte_size integer,content_hash text,entries jsonb,expected_version integer) RETURNS uuid
LANGUAGE sql SET search_path = '' AS $$ select private.reserve_document_upload(target_company,target_document,file_name,media_type,byte_size,content_hash,entries,expected_version); $$;
REVOKE ALL ON FUNCTION private.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer),public.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer),public.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer) TO authenticated;

-- Nessun ruolo applicativo modifica il file o la sua identità dopo la prenotazione.
CREATE FUNCTION private.guard_document_version() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
begin
  if (new.id,new.company_id,new.document_id,new.version_number,new.storage_path,new.file_name,new.media_type,new.byte_size,new.content_hash,new.created_at)
    is distinct from (old.id,old.company_id,old.document_id,old.version_number,old.storage_path,old.file_name,old.media_type,old.byte_size,old.content_hash,old.created_at) then
    raise exception 'Document versions are immutable' using errcode='KD004';
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.guard_document_version() FROM PUBLIC;
CREATE TRIGGER guard_document_version BEFORE UPDATE ON public.document_versions FOR EACH ROW EXECUTE FUNCTION private.guard_document_version();
