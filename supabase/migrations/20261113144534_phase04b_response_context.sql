-- Le due ricerche usano la sessione della persona, RLS e lo stesso punteggio del passo 0.3.
CREATE FUNCTION private.execution_company(target_execution uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
declare e public.agent_executions;
begin
 select * into e from public.agent_executions where id=target_execution and requested_by=auth.uid();
 if not found or not private.execution_available(e) then raise exception 'Response unavailable' using errcode='42501'; end if;
 return e.company_id;
end;
$$;
CREATE FUNCTION private.execution_document_permitted(target_execution uuid,target_document uuid,shared boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select exists(select 1 from public.agent_executions e where e.id=target_execution and e.requested_by=auth.uid() and private.execution_available(e)
  and private.can_read_document_as(e.company_id,target_document,case when shared then array(select user_id from public.conversation_members where company_id=e.company_id and conversation_id=e.conversation_id) else array[auth.uid()] end)
  and (exists(select 1 from public.agent_version_documents where company_id=e.company_id and agent_version_id=e.agent_version_id and document_id=target_document)
   or exists(select 1 from public.documents where company_id=e.company_id and id=target_document and conversation_id=e.conversation_id)));
$$;
REVOKE ALL ON FUNCTION private.execution_company(uuid),private.execution_document_permitted(uuid,uuid,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.execution_company(uuid),private.execution_document_permitted(uuid,uuid,boolean) TO authenticated;
CREATE FUNCTION public.search_response_documents(target_execution uuid,query_text text,query_embedding text,query_model text,shared boolean)
RETURNS TABLE(chunk_id uuid,document_id uuid,document_title text,version_id uuid,version_number integer,page_number integer,section text,chunk_index integer,content text,suspicious boolean,score double precision)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
declare target_company uuid:=private.execution_company(target_execution); match_count integer:=10;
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
      and private.execution_document_permitted(target_execution,d.id,shared)
  ), ranked as (
    select p.*,1-(p.embedding OPERATOR(extensions.<=>) query_embedding::extensions.vector(1024)) as meaning,
      ts_rank_cd(p.search_text,websearch_to_tsquery('italian',query_text))::double precision as words from permitted p
  ) select r.id,r.doc_id,r.title,r.version_id,r.version_number,r.page_number,r.section,r.chunk_index,r.content,r.suspicious,
    (0.65*r.meaning+0.35*least(1.0,r.words))::double precision
    from ranked r where r.meaning>=0.3 or r.words>0
    order by (0.65*r.meaning+0.35*least(1.0,r.words)) desc,r.id limit match_count;
end;
$$;
REVOKE ALL ON FUNCTION public.search_response_documents(uuid,text,text,text,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.search_response_documents(uuid,text,text,text,boolean) TO authenticated;

CREATE FUNCTION public.response_history(target_execution uuid,shared boolean)
RETURNS TABLE(id uuid,author text,body text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
declare e public.agent_executions; audience uuid[];
begin
 select * into e from public.agent_executions where agent_executions.id=target_execution and requested_by=auth.uid();
 if not found or not private.execution_available(e) or shared is null then raise exception 'Response unavailable' using errcode='42501'; end if;
 audience:=case when shared then array(select user_id from public.conversation_members where company_id=e.company_id and conversation_id=e.conversation_id) else array[auth.uid()] end;
 return query select recent.id,recent.author_name,left(recent.body,1000) from (
  select m.id,m.author_name,m.body,m.created_at from public.messages m
   where m.company_id=e.company_id and m.conversation_id=e.conversation_id and m.id<>e.question_id and m.deleted_at is null and m.author_type<>'system'
    and m.created_at<=(select created_at from public.messages where messages.id=e.question_id)
    and not exists(select 1 from unnest(audience) p where not private.can_read_message(e.company_id,m.id,p))
   order by m.created_at desc,m.id desc limit 20
 ) recent order by recent.created_at,recent.id;
end;
$$;
REVOKE ALL ON FUNCTION public.response_history(uuid,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.response_history(uuid,boolean) TO authenticated;

CREATE FUNCTION private.execution_context_valid(e public.agent_executions) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select private.execution_available(e) and cardinality(private.execution_audience(e))>0
  and not exists(select 1 from unnest(private.execution_audience(e)) p where not private.can_read_message(e.company_id,e.question_id,p))
  and not exists(select 1 from unnest(e.used_chunk_ids||e.excluded_chunk_ids) chunk where not exists(
   select 1 from public.document_chunks c join public.document_versions v on v.company_id=c.company_id and v.id=c.version_id
    where c.company_id=e.company_id and c.id=chunk and private.can_read_document_as(e.company_id,v.document_id,private.execution_audience(e))
    and v.version_number=(select max(v2.version_number) from public.document_versions v2 where v2.company_id=e.company_id and v2.document_id=v.document_id and v2.processing_status='ready')))
  and not exists(select 1 from unnest(e.history_message_ids) m cross join unnest(private.execution_audience(e)) p where not private.can_read_message(e.company_id,m,p));
$$;
REVOKE ALL ON FUNCTION private.execution_context_valid(public.agent_executions) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.prepare_agent_execution(target_execution uuid,used_chunks uuid[],excluded_chunks uuid[],history_messages uuid[],private_response boolean,public_notice boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare e public.agent_executions; notice uuid;
begin
 select * into e from public.agent_executions where id=target_execution for update;
 if not found or not private.execution_available(e) or e.dispatched_at is not null or used_chunks is null or excluded_chunks is null or history_messages is null
  or cardinality(used_chunks)>10 or cardinality(excluded_chunks)>10 or cardinality(history_messages)>20 or private_response is null or public_notice is null then
  raise exception 'Response unavailable' using errcode='42501';
 end if;
 e.visibility:=case when private_response then 'private' else 'all' end;e.used_chunk_ids:=used_chunks;e.excluded_chunk_ids:=excluded_chunks;e.history_message_ids:=history_messages;
 if not private.execution_context_valid(e) then raise exception 'Response context unavailable' using errcode='42501'; end if;
 if exists(select 1 from unnest(used_chunks||excluded_chunks) chunk where not exists(
  select 1 from public.document_chunks c join public.document_versions v on v.company_id=c.company_id and v.id=c.version_id
  where c.company_id=e.company_id and c.id=chunk and c.suspicious=(chunk=any(excluded_chunks)) and (
   exists(select 1 from public.agent_version_documents where company_id=e.company_id and agent_version_id=e.agent_version_id and document_id=v.document_id)
   or exists(select 1 from public.documents where company_id=e.company_id and id=v.document_id and conversation_id=e.conversation_id)))) then
  raise exception 'Invalid response sources' using errcode='42501';
 end if;
 if exists(select 1 from unnest(history_messages) message where not exists(select 1 from public.messages m where m.company_id=e.company_id and m.id=message and m.conversation_id=e.conversation_id and m.deleted_at is null)) then
  raise exception 'Invalid response history' using errcode='42501';
 end if;
 if public_notice and private_response and not exists(select 1 from public.conversation_members p where p.company_id=e.company_id and p.conversation_id=e.conversation_id and not private.can_read_message(e.company_id,e.question_id,p.user_id)) then
  select notice_id into notice from public.agent_executions where company_id=e.company_id and question_id=e.question_id and agent_id=e.agent_id and notice_id is not null order by created_at limit 1;
  if notice is null then
  insert into public.messages(company_id,conversation_id,author_type,author_name,body)
   values(e.company_id,e.conversation_id,'agent',(select name from public.agents where id=e.agent_id),'Per rispondere mi serve un documento che non tutti i membri di questa stanza possono vedere. Ti rispondo in privato.') returning id into notice;
  end if;
 end if;
 update public.agent_executions set used_chunk_ids=used_chunks,excluded_chunk_ids=excluded_chunks,history_message_ids=history_messages,visibility=e.visibility,notice_id=notice,dispatched_at=clock_timestamp() where id=e.id;
end;
$$;
CREATE FUNCTION public.check_agent_execution(target_execution uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select coalesce((select case when e.cancel_requested then 'cancelled' when private.execution_context_valid(e) then 'ready' else 'unavailable' end from public.agent_executions e where id=target_execution),'unavailable');
$$;
REVOKE ALL ON FUNCTION public.prepare_agent_execution(uuid,uuid[],uuid[],uuid[],boolean,boolean),public.check_agent_execution(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_agent_execution(uuid,uuid[],uuid[],uuid[],boolean,boolean),public.check_agent_execution(uuid) TO service_role;
