-- Gli allegati conservano versioni, indice e archivio del passo 0.3.
ALTER TABLE public.documents ADD COLUMN conversation_id uuid;
ALTER TABLE public.documents ADD CONSTRAINT documents_conversation_fkey FOREIGN KEY(company_id,conversation_id) REFERENCES public.conversations(company_id,id) ON DELETE CASCADE;
ALTER TABLE public.document_access ADD COLUMN conversation_id uuid;
ALTER TABLE public.document_access ADD CONSTRAINT document_access_conversation_fkey FOREIGN KEY(company_id,conversation_id) REFERENCES public.conversations(company_id,id) ON DELETE CASCADE;
ALTER TABLE public.document_access DROP CONSTRAINT document_access_kind_check;
ALTER TABLE public.document_access DROP CONSTRAINT document_access_check;
ALTER TABLE public.document_access ADD CONSTRAINT document_access_kind_check CHECK(kind IN ('company','department','person','conversation'));
ALTER TABLE public.document_access ADD CONSTRAINT document_access_check CHECK(
 (kind='company' AND department_id IS NULL AND user_id IS NULL AND conversation_id IS NULL)
 OR (kind='department' AND department_id IS NOT NULL AND user_id IS NULL AND conversation_id IS NULL)
 OR (kind='person' AND department_id IS NULL AND user_id IS NOT NULL AND conversation_id IS NULL)
 OR (kind='conversation' AND department_id IS NULL AND user_id IS NULL AND conversation_id IS NOT NULL AND access_level='read'));

CREATE OR REPLACE FUNCTION private.can_read_document_as(target_company uuid,target_document uuid,audience uuid[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select coalesce(cardinality(audience)>0,false) and exists(select 1 from public.documents d where d.company_id=target_company and d.id=target_document
 and not exists(select 1 from unnest(audience) person where person is null
   or not exists(select 1 from public.memberships m where m.company_id=target_company and m.user_id=person)
   or not (case when d.conversation_id is not null then private.is_conversation_member(target_company,d.conversation_id,person)
    else private.is_current_uploader(target_company,target_document,person)
     or exists(select 1 from public.document_access a where a.company_id=target_company and a.document_id=target_document
       and (a.kind='company' or a.user_id=person or exists(select 1 from public.department_members dm
        where dm.company_id=target_company and dm.department_id=a.department_id and dm.user_id=person))) end)));
$$;
CREATE OR REPLACE FUNCTION private.can_edit_document(target_company uuid,target_document uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select private.is_member(target_company) and exists(select 1 from public.documents d where d.company_id=target_company and d.id=target_document
   and (d.conversation_id is null or private.is_conversation_member(target_company,d.conversation_id)))
 and (private.is_current_uploader(target_company,target_document,auth.uid()) or private.company_role(target_company)='owner');
$$;
DROP POLICY documents_read ON public.documents;
CREATE POLICY documents_read ON public.documents FOR SELECT TO authenticated USING(
 private.can_read_document(company_id,id) OR (conversation_id IS NULL AND private.company_role(company_id) IN ('owner','admin')));
-- L'accesso della conversazione è indivisibile: non si trasforma in un documento pubblico.
CREATE FUNCTION private.guard_conversation_document_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation uuid;
begin
 select conversation_id into conversation from public.documents where company_id=new.company_id and id=new.document_id;
 if (conversation is null and new.kind='conversation') or (conversation is not null and (new.kind<>'conversation' or new.conversation_id is distinct from conversation)) then
  raise exception 'Conversation attachment access is fixed' using errcode='42501';
 end if;
 return new;
end;
$$;
CREATE TRIGGER guard_conversation_document_access BEFORE INSERT OR UPDATE ON public.document_access FOR EACH ROW EXECUTE FUNCTION private.guard_conversation_document_access();
REVOKE ALL ON FUNCTION private.guard_conversation_document_access() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.preview_conversation_member(target_company uuid,target_conversation uuid,person uuid) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
declare hidden integer;
begin
 if not private.is_conversation_member(target_company,target_conversation) or not exists(select 1 from public.conversations where company_id=target_company and id=target_conversation and kind='room') then raise exception 'Room membership required' using errcode='42501'; end if;
 if not exists(select 1 from public.memberships where company_id=target_company and user_id=person) then raise exception 'Company member required' using errcode='KC001'; end if;
 select count(*) into hidden from public.messages m where m.company_id=target_company and m.conversation_id=target_conversation and (
   not coalesce(m.visibility='all' or m.recipient_id=person or m.author_id=person,false)
   or exists(select 1 from public.message_sources s join public.documents d on d.company_id=s.company_id and d.id=s.document_id
     where s.company_id=m.company_id and s.message_id=m.id and d.conversation_id is distinct from target_conversation
       and not private.can_read_document_as(target_company,s.document_id,array[person])));
 return hidden;
end;
$$;
CREATE FUNCTION private.conversation_document_audience(target_company uuid,target_conversation uuid,target_document uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
declare audience uuid[];
begin
 if not private.is_conversation_member(target_company,target_conversation) or not private.can_read_document(target_company,target_document) then raise exception 'Source unavailable' using errcode='42501'; end if;
 select array_agg(user_id) into audience from public.conversation_members where company_id=target_company and conversation_id=target_conversation;
 return private.can_read_document(target_company,target_document,audience);
end;
$$;

DROP FUNCTION public.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer);
DROP FUNCTION private.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer);
CREATE OR REPLACE FUNCTION private.reserve_document_upload(target_company uuid,target_document uuid,file_name text,media_type text,byte_size integer,content_hash text,entries jsonb,expected_version integer,target_conversation uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare document_key uuid:=target_document; version_id uuid:=gen_random_uuid(); last_number integer; failed_constraint text;
begin
  if not private.is_member(target_company) then raise exception 'Membership required' using errcode='42501'; end if;
  -- Serializza le prenotazioni della stessa persona e dello stesso contenuto (sempre in quest'ordine).
  perform pg_advisory_xact_lock(hashtextextended('koala.upload.person:'||target_company::text||':'||auth.uid()::text,0));
  perform pg_advisory_xact_lock(hashtextextended('koala.upload.content:'||target_company::text||':'||coalesce($6,''),0));
  if (select count(*) from public.document_versions v where v.company_id=target_company and v.created_by=auth.uid()
      and v.processing_status in ('pending','failed') and v.created_at>now()-interval '24 hours')>=private.document_pending_limit() then
    raise exception 'Too many pending or failed uploads' using errcode='KD006';
  end if;
  if target_conversation is not null then perform private.require_conversation(target_company,target_conversation); end if;
  if document_key is null then
    insert into public.documents(company_id,title,uploaded_by,conversation_id) values(target_company,file_name,auth.uid(),target_conversation) returning id into document_key;
    if target_conversation is null then perform private.set_document_access(target_company,document_key,entries);
    else
     if entries is distinct from '[]'::jsonb then raise exception 'Conversation attachment access is fixed' using errcode='KD001'; end if;
     insert into public.document_access(company_id,document_id,kind,conversation_id) values(target_company,document_key,'conversation',target_conversation);
    end if;
  end if;
  perform 1 from public.documents d where d.company_id=target_company and d.id=document_key and d.status='active' for update;
  if not found or not private.can_write_document(target_company,document_key) then raise exception 'Write permission required' using errcode='42501'; end if;
  select coalesce(max(v.version_number),0) into last_number from public.document_versions v where v.company_id=target_company and v.document_id=document_key;
  if expected_version is distinct from last_number then raise exception 'Document changed after reading' using errcode='KD002'; end if;
  -- Stesso percorso per ogni chiamante: le versioni non leggibili sono escluse dal predicato,
  -- senza messaggi o rami diversi.
  if exists(select 1 from public.document_versions v where v.company_id=target_company and v.content_hash=$6
      and v.processing_status<>'failed'
      and (v.processing_status<>'pending' or exists(select 1 from storage.objects o where o.bucket_id='documents' and o.name=v.storage_path))
      and private.can_read_document(target_company,v.document_id)) then
    raise exception 'Identical content already uploaded' using errcode='KD003';
  end if;
  insert into public.document_versions(id,company_id,document_id,version_number,storage_path,file_name,media_type,byte_size,content_hash,created_by)
    values(version_id,target_company,document_key,last_number+1,target_company::text||'/'||document_key::text||'/'||version_id::text,file_name,media_type,byte_size,content_hash,auth.uid());
  return version_id;
exception when unique_violation then
  get stacked diagnostics failed_constraint = constraint_name;
  if failed_constraint='document_versions_company_id_document_id_version_number_key' then
    raise exception 'Document changed after reading' using errcode='KD002';
  end if;
  raise;
end;
$$;


CREATE FUNCTION public.reserve_document_upload(target_company uuid,target_document uuid,file_name text,media_type text,byte_size integer,content_hash text,entries jsonb,expected_version integer,target_conversation uuid DEFAULT NULL) RETURNS uuid LANGUAGE sql SET search_path='' AS $$ select private.reserve_document_upload(target_company,target_document,file_name,media_type,byte_size,content_hash,entries,expected_version,target_conversation); $$;
REVOKE ALL ON FUNCTION private.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer,uuid),public.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer,uuid),public.reserve_document_upload(uuid,uuid,text,text,integer,text,jsonb,integer,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.set_document_access(target_company uuid,target_document uuid, entries jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare before_access jsonb; normalized jsonb;
begin
  perform 1 from public.documents where company_id=target_company and id=target_document for update;
  if not found or not private.can_edit_document(target_company,target_document) then raise exception 'Document access permission required' using errcode='42501'; end if;
  if exists(select 1 from public.documents where company_id=target_company and id=target_document and conversation_id is not null) then raise exception 'Conversation attachment access is fixed' using errcode='42501'; end if;
  normalized := private.validated_document_access(entries);
  before_access := private.document_access_snapshot(target_company,target_document);
  -- La riscrittura completa è registrata qui sotto come un solo evento con prima e dopo.
  perform set_config('koala.document_access_write',target_document::text,true);
  delete from public.document_access where company_id=target_company and document_id=target_document;
  insert into public.document_access(company_id,document_id,kind,access_level,department_id,user_id)
    select target_company,target_document,e.kind,e.access_level,e.department_id,e.user_id
    from jsonb_to_recordset(normalized) e(kind text,access_level text,department_id uuid,user_id uuid);
  perform set_config('koala.document_access_write','',true);
  perform private.record_access_event(target_company,'document_access_changed',null,null,target_document,
    jsonb_build_object('document',(select title from public.documents where company_id=target_company and id=target_document),
      'before',before_access,'after',private.document_access_snapshot(target_company,target_document)));
exception when foreign_key_violation then
  raise exception 'Access target outside the company' using errcode = 'KD001';
end;
$$;


CREATE FUNCTION public.preview_conversation_member(target_company uuid,target_conversation uuid,person uuid) RETURNS integer LANGUAGE sql SET search_path='' AS $$ select private.preview_conversation_member(target_company,target_conversation,person); $$;
REVOKE ALL ON FUNCTION private.preview_conversation_member(uuid,uuid,uuid),public.preview_conversation_member(uuid,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.preview_conversation_member(uuid,uuid,uuid),public.preview_conversation_member(uuid,uuid,uuid) TO authenticated;

CREATE FUNCTION public.conversation_document_audience(target_company uuid,target_conversation uuid,target_document uuid) RETURNS boolean LANGUAGE sql SET search_path='' AS $$ select private.conversation_document_audience(target_company,target_conversation,target_document); $$;
REVOKE ALL ON FUNCTION private.conversation_document_audience(uuid,uuid,uuid),public.conversation_document_audience(uuid,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.conversation_document_audience(uuid,uuid,uuid),public.conversation_document_audience(uuid,uuid,uuid) TO authenticated;
