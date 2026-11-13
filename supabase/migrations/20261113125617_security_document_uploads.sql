-- Rilettura di sicurezza del passo 0.3: caricamenti e presa in carico.
-- 1. Il doppione si cerca solo fra i documenti leggibili da chi carica: nessun indizio
--    su contenuti riservati. Le versioni fallite o senza file non contano.
ALTER TABLE public.document_versions DROP CONSTRAINT document_versions_company_id_content_hash_key;
CREATE INDEX document_versions_content ON public.document_versions(company_id,content_hash);
CREATE INDEX document_versions_open_uploads ON public.document_versions(company_id,created_by,created_at) WHERE processing_status IN ('pending','failed');
ALTER TABLE public.document_versions ADD COLUMN processing_claimed_at timestamptz;
UPDATE public.document_versions SET processing_claimed_at=created_at WHERE processing_status='processing';

-- Limite per persona delle versioni in attesa o fallite nelle ultime 24 ore.
-- Predefinito 20; si cambia con ALTER DATABASE postgres SET koala.document_pending_limit = '30'.
CREATE FUNCTION private.document_pending_limit() RETURNS integer
LANGUAGE sql STABLE SET search_path = '' AS $$
  select coalesce(nullif(current_setting('koala.document_pending_limit',true),'')::integer,20);
$$;

CREATE OR REPLACE FUNCTION private.reserve_document_upload(target_company uuid,target_document uuid,file_name text,media_type text,byte_size integer,content_hash text,entries jsonb,expected_version integer) RETURNS uuid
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
  if document_key is null then
    insert into public.documents(company_id,title,uploaded_by) values(target_company,file_name,auth.uid()) returning id into document_key;
    perform private.set_document_access(target_company,document_key,entries);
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

-- 2. La presa in carico spetta solo al server. Il server verifica prima il diritto di
--    aggiornare con la sessione della persona, poi chiama questa funzione con il servizio.
DROP FUNCTION public.claim_document_processing(uuid,uuid);
DROP FUNCTION private.claim_document_processing(uuid,uuid);
CREATE FUNCTION private.document_processing_actor(target_company uuid,target_version uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
declare target_document uuid;
begin
  select document_id into target_document from public.document_versions where company_id=target_company and id=target_version;
  if target_document is null or not private.can_write_document(target_company,target_document) then
    raise exception 'Write permission required' using errcode='42501';
  end if;
  return auth.uid();
end;
$$;
CREATE FUNCTION public.document_processing_actor(target_company uuid,target_version uuid) RETURNS uuid
LANGUAGE sql STABLE SET search_path = '' AS $$ select private.document_processing_actor(target_company,target_version); $$;
REVOKE ALL ON FUNCTION private.document_processing_actor(uuid,uuid),public.document_processing_actor(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.document_processing_actor(uuid,uuid),public.document_processing_actor(uuid,uuid) TO authenticated;

-- Primo tentativo: solo la versione in attesa di chi l'ha caricata.
-- Nuovo tentativo: versione fallita, oppure ferma in attesa o in elaborazione da oltre 10 minuti.
CREATE FUNCTION private.claim_document_processing(target_company uuid,target_version uuid,actor uuid,retrying boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare version public.document_versions; token uuid:=gen_random_uuid(); stale constant interval:=interval '10 minutes';
begin
  select * into version from public.document_versions where company_id=target_company and id=target_version for update;
  if not found or actor is null or retrying is null or not exists(select 1 from public.memberships where company_id=target_company and user_id=actor) then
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
CREATE FUNCTION public.claim_document_processing(target_company uuid,target_version uuid,actor uuid,retrying boolean) RETURNS uuid
LANGUAGE sql SET search_path = '' AS $$ select private.claim_document_processing(target_company,target_version,actor,retrying); $$;
REVOKE ALL ON FUNCTION private.claim_document_processing(uuid,uuid,uuid,boolean),public.claim_document_processing(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.claim_document_processing(uuid,uuid,uuid,boolean),public.claim_document_processing(uuid,uuid,uuid,boolean) TO service_role;
REVOKE ALL ON FUNCTION private.document_pending_limit() FROM PUBLIC,anon,authenticated,service_role;
