-- Correzioni della rilettura di sicurezza del passo 0.4a: allegati delle conversazioni.

-- Le notifiche degli allegati partono alla creazione e ai cambi di stato, non a ogni battito.
DROP TRIGGER notify_attachment_change ON public.document_versions;
CREATE CONSTRAINT TRIGGER notify_attachment_insert AFTER INSERT ON public.document_versions DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION private.notify_attachment_change();
CREATE CONSTRAINT TRIGGER notify_attachment_status AFTER UPDATE OF processing_status ON public.document_versions DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN (old.processing_status IS DISTINCT FROM new.processing_status) EXECUTE FUNCTION private.notify_attachment_change();

-- Allegati: nuove versioni e gestione soltanto da chi li ha caricati, finché è membro.
-- Il titolare non ha poteri aggiuntivi su un allegato per il solo fatto di essere membro.
CREATE OR REPLACE FUNCTION private.can_write_document_as(target_company uuid,target_document uuid,person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select private.can_read_document_as(target_company,target_document,array[person]) and (
   private.is_current_uploader(target_company,target_document,person)
   or (not exists(select 1 from public.documents where company_id=target_company and id=target_document and conversation_id is not null) and (
    exists(select 1 from public.memberships where company_id=target_company and user_id=person and role='owner')
    or exists(select 1 from public.document_access a where a.company_id=target_company and a.document_id=target_document and a.access_level='write'
      and (a.kind='company' or a.user_id=person or exists(select 1 from public.department_members dm where dm.company_id=target_company and dm.department_id=a.department_id and dm.user_id=person))))));
$$;
CREATE OR REPLACE FUNCTION private.can_edit_document(target_company uuid,target_document uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select private.is_member(target_company) and exists(select 1 from public.documents d where d.company_id=target_company and d.id=target_document
   and (private.is_current_uploader(target_company,target_document,auth.uid())
    or (d.conversation_id is null and private.company_role(target_company)='owner'))
   and (d.conversation_id is null or private.is_conversation_member(target_company,d.conversation_id,auth.uid())));
$$;

-- Un documento di una conversazione non entra mai nelle conoscenze di un agente.
CREATE FUNCTION private.guard_agent_conversation_document() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 if exists(select 1 from public.documents where company_id=new.company_id and id=new.document_id and conversation_id is not null) then
  raise exception 'Conversation documents cannot be assigned to agents' using errcode='KA008';
 end if;
 return new;
end;
$$;
REVOKE ALL ON FUNCTION private.guard_agent_conversation_document() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER guard_agent_conversation_document BEFORE INSERT OR UPDATE ON public.agent_version_documents
 FOR EACH ROW EXECUTE FUNCTION private.guard_agent_conversation_document();
CREATE OR REPLACE FUNCTION private.set_agent_document(target_company uuid,target_version uuid,target_document uuid,assigned boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  if not private.can_manage_agents(target_company) or (assigned and not private.can_read_document(target_company,target_document)) then
    raise exception 'Agent and document permission required' using errcode='42501';
  end if;
  if assigned and exists(select 1 from public.documents where company_id=target_company and id=target_document and conversation_id is not null) then
    raise exception 'Conversation documents cannot be assigned to agents' using errcode='KA008';
  end if;
  perform 1 from public.agent_versions where company_id=target_company and id=target_version and status='draft' for update;
  if not found then raise exception 'Only drafts accept document changes' using errcode='KA002'; end if;
  if assigned then
    insert into public.agent_version_documents(company_id,agent_version_id,document_id) values(target_company,target_version,target_document) on conflict do nothing;
  else
    delete from public.agent_version_documents where company_id=target_company and agent_version_id=target_version and document_id=target_document;
  end if;
end;
$$;

-- Il controllo «contenuto identico» non riguarda gli allegati delle conversazioni, in nessun senso.
CREATE OR REPLACE FUNCTION private.reserve_document_upload(target_company uuid,target_document uuid,file_name text,media_type text,byte_size integer,content_hash text,entries jsonb,expected_version integer,target_conversation uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare document_key uuid:=target_document; version_id uuid:=gen_random_uuid(); last_number integer; failed_constraint text; attachment_of uuid;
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
  select d.conversation_id into attachment_of from public.documents d where d.company_id=target_company and d.id=document_key and d.status='active' for update;
  if not found or not private.can_write_document(target_company,document_key) then raise exception 'Write permission required' using errcode='42501'; end if;
  select coalesce(max(v.version_number),0) into last_number from public.document_versions v where v.company_id=target_company and v.document_id=document_key;
  if expected_version is distinct from last_number then raise exception 'Document changed after reading' using errcode='KD002'; end if;
  -- Stesso percorso per ogni chiamante: le versioni non leggibili sono escluse dal predicato,
  -- senza messaggi o rami diversi. Gli allegati non sono né controllati né confrontati.
  if attachment_of is null and exists(select 1 from public.document_versions v join public.documents d on d.company_id=v.company_id and d.id=v.document_id
      where v.company_id=target_company and v.content_hash=$6 and d.conversation_id is null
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
