CREATE FUNCTION public.finish_agent_execution(target_execution uuid,final_outcome text,answer text,model_name text,prompt_tokens integer,completion_tokens integer,readable_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare e public.agent_executions; response uuid; charge integer; result_outcome text:=final_outcome; why text:=readable_reason;
begin
 select * into e from public.agent_executions where id=target_execution;
 if not found then raise exception 'Response unavailable' using errcode='42501'; end if;
 -- Stesso ordine della presa in carico, anche con completamento e ripetizione simultanei.
 perform 1 from public.messages where company_id=e.company_id and id=e.question_id for update;
 perform 1 from public.conversations where company_id=e.company_id and id=e.conversation_id for update;
 perform 1 from public.company_token_budgets where company_id=e.company_id for update;
 perform 1 from public.monthly_token_usage where company_id=e.company_id and month=e.usage_month for update;
 select * into e from public.agent_executions where id=target_execution for update;
 if e.outcome is not null then return jsonb_build_object('outcome',e.outcome,'responseId',e.response_id,'reason',e.reason); end if;
 if final_outcome not in ('completed','failed','cancelled') or length(readable_reason)>500 or length(model_name)>200 or prompt_tokens<0 or completion_tokens<0 then
  raise exception 'Invalid execution result' using errcode='22023';
 end if;
 if e.cancel_requested then result_outcome:='cancelled';why:='Risposta fermata.';
 elsif final_outcome='completed' and (not private.execution_context_valid(e) or e.dispatched_at is null) then
  result_outcome:='failed';why:='La conversazione, l’agente o gli accessi sono cambiati. Riprova.';
 end if;
 if result_outcome='completed' then
  if answer is null or length(btrim(answer)) not between 1 and 20000 or model_name is null then raise exception 'Invalid answer' using errcode='22023'; end if;
  insert into public.messages(company_id,conversation_id,author_type,author_name,body,visibility,recipient_id)
   values(e.company_id,e.conversation_id,'agent',(select name from public.agents where id=e.agent_id),answer,e.visibility,case when e.visibility='private' then e.requested_by end) returning id into response;
  insert into public.message_sources(company_id,message_id,document_id,version_id,chunk_id)
   select e.company_id,response,v.document_id,c.version_id,c.id from public.document_chunks c join public.document_versions v on v.company_id=c.company_id and v.id=c.version_id
    where c.company_id=e.company_id and c.id=any(e.used_chunk_ids);
  -- Anche una frase della cronologia porta con sé i diritti delle sue fonti.
  insert into public.message_sources(company_id,message_id,document_id,version_id,chunk_id)
   select company_id,response,document_id,version_id,chunk_id from public.message_sources where company_id=e.company_id and message_id=any(e.history_message_ids||array[e.question_id]) on conflict do nothing;
  insert into private.message_replies(company_id,conversation_id,message_id,reply_to_id) values(e.company_id,e.conversation_id,response,e.question_id);
  why:=null;
 end if;
 -- Se il fornitore non comunica consumi, si conserva la stima: un errore non regala consumi.
 charge:=case when prompt_tokens is not null and completion_tokens is not null then prompt_tokens+completion_tokens when e.dispatched_at is not null then e.reserved_tokens else 0 end;
 update public.monthly_token_usage set reserved_tokens=reserved_tokens-e.reserved_tokens,used_tokens=used_tokens+charge where company_id=e.company_id and month=e.usage_month;
 update public.agent_executions set outcome=result_outcome,reason=why,response_id=response,actual_model=model_name,input_tokens=prompt_tokens,output_tokens=completion_tokens,
  duration_ms=least(2147483647,greatest(0,extract(epoch from (clock_timestamp()-created_at))*1000))::integer,finished_at=clock_timestamp(),charged_tokens=charge where id=e.id;
 return jsonb_build_object('outcome',result_outcome,'responseId',response,'reason',why);
end;
$$;
REVOKE ALL ON FUNCTION public.finish_agent_execution(uuid,text,text,text,integer,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_agent_execution(uuid,text,text,text,integer,integer,text) TO service_role;
CREATE FUNCTION public.cancel_agent_execution(target_execution uuid,actor uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 update public.agent_executions set cancel_requested=true where id=target_execution and requested_by=actor and outcome is null
  and private.is_conversation_member(company_id,conversation_id,actor);
end;
$$;
REVOKE ALL ON FUNCTION public.cancel_agent_execution(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_agent_execution(uuid,uuid) TO service_role;

-- Stato minimo del proprio invio; nessun accesso alla traccia per i membri ordinari.
CREATE FUNCTION public.my_response_states(target_company uuid,target_conversation uuid)
RETURNS TABLE(question_id uuid,agent_id uuid,outcome text,reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select distinct on (e.question_id,e.agent_id) e.question_id,e.agent_id,coalesce(e.outcome,'running'),e.reason
 from public.agent_executions e where e.company_id=target_company and e.conversation_id=target_conversation and e.requested_by=auth.uid()
  and private.can_read_message(e.company_id,e.question_id,auth.uid())
 order by e.question_id,e.agent_id,(e.outcome='completed' or e.outcome is null) desc,e.created_at desc;
$$;
REVOKE ALL ON FUNCTION public.my_response_states(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.my_response_states(uuid,uuid) TO authenticated;
