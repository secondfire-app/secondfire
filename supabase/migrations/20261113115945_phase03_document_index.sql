INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES('documents','documents',false,10485760,ARRAY['text/plain','text/markdown','application/pdf']);
CREATE FUNCTION private.can_read_document_file(path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select exists(select 1 from public.document_versions v where v.storage_path=path and private.can_read_document(v.company_id,v.document_id));
$$;
CREATE FUNCTION private.can_upload_document_file(path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select exists(select 1 from public.document_versions v where v.storage_path=path and v.created_by=auth.uid()
    and v.processing_status='pending' and private.can_write_document(v.company_id,v.document_id));
$$;
REVOKE ALL ON FUNCTION private.can_read_document_file(text),private.can_upload_document_file(text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.can_read_document_file(text),private.can_upload_document_file(text) TO authenticated;
CREATE POLICY document_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id='documents' and private.can_read_document_file(name));
CREATE POLICY document_files_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id='documents' and private.can_upload_document_file(name));
-- Nessuna UPDATE/DELETE: un file nuovo è sempre una versione nuova.

CREATE FUNCTION private.claim_document_processing(target_company uuid,target_version uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare version public.document_versions; token uuid:=gen_random_uuid();
begin
  select * into version from public.document_versions where company_id=target_company and id=target_version for update;
  if not found or not private.can_write_document(target_company,version.document_id) then raise exception 'Write permission required' using errcode='42501'; end if;
  if version.processing_status not in ('pending','failed') then raise exception 'Version is already processing or ready' using errcode='KD005'; end if;
  update public.document_versions set processing_status='processing',processing_token=token,failure_reason=null,processed_at=null where id=target_version;
  return token;
end;
$$;
CREATE FUNCTION public.claim_document_processing(target_company uuid,target_version uuid) RETURNS uuid
LANGUAGE sql SET search_path = '' AS $$ select private.claim_document_processing(target_company,target_version); $$;
REVOKE ALL ON FUNCTION private.claim_document_processing(uuid,uuid),public.claim_document_processing(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.claim_document_processing(uuid,uuid),public.claim_document_processing(uuid,uuid) TO authenticated;

-- Il servizio può solo salvare il risultato dell'elaborazione. Non legge pezzi
-- per conto di una persona e non può eseguire la ricerca.
CREATE FUNCTION private.finish_document_processing(target_company uuid,target_version uuid,token uuid,pieces jsonb,failure text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare version public.document_versions;
begin
  select * into version from public.document_versions where company_id=target_company and id=target_version for update;
  if not found or (version.processing_status='processing' and token is distinct from version.processing_token)
    or version.processing_status not in ('processing','pending') or (version.processing_status='pending' and failure is null) then
    raise exception 'Invalid processing attempt' using errcode='KD005';
  end if;
  if failure is not null then
    update public.document_versions set processing_status='failed',failure_reason=failure,processing_token=null,processed_at=now() where id=target_version;
    return;
  end if;
  if jsonb_typeof(pieces)<>'array' or jsonb_array_length(pieces) not between 1 and 5000 then raise exception 'Invalid chunks' using errcode='KD001'; end if;
  insert into public.document_chunks(company_id,version_id,chunk_index,page_number,section,content,embedding,embedding_model,embedding_dimensions,suspicious)
    select target_company,target_version,p.chunk_index,p.page_number,p.section,p.content,p.embedding::extensions.vector(1024),p.embedding_model,p.embedding_dimensions,p.suspicious
    from jsonb_to_recordset(pieces) p(chunk_index integer,page_number integer,section text,content text,embedding text,embedding_model text,embedding_dimensions integer,suspicious boolean);
  update public.document_versions set processing_status='ready',failure_reason=null,processing_token=null,processed_at=now() where id=target_version;
end;
$$;
CREATE FUNCTION public.finish_document_processing(target_company uuid,target_version uuid,token uuid,pieces jsonb,failure text) RETURNS void
LANGUAGE sql SET search_path = '' AS $$ select private.finish_document_processing(target_company,target_version,token,pieces,failure); $$;
REVOKE ALL ON FUNCTION private.finish_document_processing(uuid,uuid,uuid,jsonb,text),public.finish_document_processing(uuid,uuid,uuid,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.finish_document_processing(uuid,uuid,uuid,jsonb,text),public.finish_document_processing(uuid,uuid,uuid,jsonb,text) TO service_role;

CREATE FUNCTION private.agent_uses_document(target_company uuid,target_agent uuid,target_document uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select private.is_member(target_company) and exists(select 1 from public.agent_versions v join public.agent_version_documents d
    on d.company_id=v.company_id and d.agent_version_id=v.id where v.company_id=target_company and v.agent_id=target_agent and v.status='published' and d.document_id=target_document);
$$;
REVOKE ALL ON FUNCTION private.agent_uses_document(uuid,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.agent_uses_document(uuid,uuid,uuid) TO authenticated;
CREATE FUNCTION public.search_documents(target_company uuid,query_text text,query_embedding text,query_model text,target_agent uuid DEFAULT NULL,match_count integer DEFAULT 10)
RETURNS TABLE(chunk_id uuid,document_id uuid,document_title text,version_id uuid,version_number integer,page_number integer,section text,chunk_index integer,content text,suspicious boolean,score double precision)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
begin
  if auth.uid() is null or length(query_text) not between 1 and 500 or match_count not between 1 and 30 or query_model not in ('bge-m3','deterministic-test') then
    raise exception 'Invalid search' using errcode='KD001';
  end if;
  return query
  -- Il confine MATERIALIZED applica RLS e il predicato comune prima di punteggi
  -- e combinazione. Non vengono mai passati pezzi al modello degli embedding.
  with permitted as materialized (
    select c.*,d.id as doc_id,d.title,v.version_number from public.document_chunks c
    join public.document_versions v on v.company_id=c.company_id and v.id=c.version_id
    join public.documents d on d.company_id=v.company_id and d.id=v.document_id
    where c.company_id=target_company and d.status='active' and v.processing_status='ready'
      and c.embedding_model=query_model and private.can_read_document(target_company,d.id)
      and v.version_number=(select max(v2.version_number) from public.document_versions v2
        where v2.company_id=target_company and v2.document_id=d.id and v2.processing_status='ready')
      and (target_agent is null or private.agent_uses_document(target_company,target_agent,d.id))
  ), ranked as (
    select p.*,1-(p.embedding OPERATOR(extensions.<=>) query_embedding::extensions.vector(1024)) as meaning,
      ts_rank_cd(p.search_text,websearch_to_tsquery('italian',query_text))::double precision as words from permitted p
  ) select r.id,r.doc_id,r.title,r.version_id,r.version_number,r.page_number,r.section,r.chunk_index,r.content,r.suspicious,
    (0.65*r.meaning+0.35*least(1.0,r.words))::double precision
    from ranked r where r.meaning>=0.3 or r.words>0
    order by (0.65*r.meaning+0.35*least(1.0,r.words)) desc,r.id limit match_count;
end;
$$;
REVOKE ALL ON FUNCTION public.search_documents(uuid,text,text,text,uuid,integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.search_documents(uuid,text,text,text,uuid,integer) TO authenticated;
