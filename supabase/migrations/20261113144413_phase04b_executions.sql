-- Risposte: scritture solo dal servizio; letture con permessi correnti.
CREATE TABLE public.company_token_budgets (
 company_id uuid PRIMARY KEY REFERENCES public.companies(company_id) ON DELETE CASCADE,
 monthly_limit bigint NOT NULL CHECK(monthly_limit BETWEEN 0 AND 1000000000)
);
CREATE TABLE public.monthly_token_usage (
 company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
 month date NOT NULL, used_tokens bigint NOT NULL DEFAULT 0 CHECK(used_tokens>=0),
 reserved_tokens bigint NOT NULL DEFAULT 0 CHECK(reserved_tokens>=0), PRIMARY KEY(company_id,month)
);
CREATE TABLE public.agent_executions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
 conversation_id uuid NOT NULL, question_id uuid NOT NULL, response_id uuid, notice_id uuid,
 agent_id uuid NOT NULL, agent_version_id uuid, requested_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 requested_level text CHECK(requested_level IN ('standard','advanced')), actual_model text CHECK(length(actual_model)<=200),
 used_chunk_ids uuid[] NOT NULL DEFAULT '{}', excluded_chunk_ids uuid[] NOT NULL DEFAULT '{}', history_message_ids uuid[] NOT NULL DEFAULT '{}',
 visibility text NOT NULL DEFAULT 'private' CHECK(visibility IN ('all','private')),
 input_tokens integer CHECK(input_tokens>=0), output_tokens integer CHECK(output_tokens>=0),
 duration_ms integer CHECK(duration_ms>=0), outcome text CHECK(outcome IN ('completed','failed','cancelled','refused_budget','refused_no_version')),
 reason text CHECK(length(reason)<=500), created_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz,
 dispatched_at timestamptz, cancel_requested boolean NOT NULL DEFAULT false,
 usage_month date NOT NULL, reserved_tokens integer NOT NULL DEFAULT 0 CHECK(reserved_tokens>=0), charged_tokens integer NOT NULL DEFAULT 0 CHECK(charged_tokens>=0),
 UNIQUE(company_id,id),
 FOREIGN KEY(company_id,conversation_id,question_id) REFERENCES public.messages(company_id,conversation_id,id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,response_id) REFERENCES public.messages(company_id,id),
 FOREIGN KEY(company_id,notice_id) REFERENCES public.messages(company_id,id),
 FOREIGN KEY(company_id,agent_id) REFERENCES public.agents(company_id,id),
 FOREIGN KEY(company_id,agent_version_id) REFERENCES public.agent_versions(company_id,id)
);
-- Un esito fallito può essere riprovato esplicitamente; completato e in corso sono esclusivi.
CREATE UNIQUE INDEX execution_one_response ON public.agent_executions(company_id,question_id,agent_id) WHERE outcome IS NULL OR outcome='completed';
CREATE INDEX executions_company ON public.agent_executions(company_id,created_at);
ALTER TABLE public.company_token_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_token_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_executions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_token_budgets,public.monthly_token_usage,public.agent_executions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.company_token_budgets,public.monthly_token_usage,public.agent_executions TO authenticated;
CREATE POLICY budget_owner_read ON public.company_token_budgets FOR SELECT TO authenticated USING(private.company_role(company_id)='owner');
CREATE POLICY usage_owner_read ON public.monthly_token_usage FOR SELECT TO authenticated USING(private.company_role(company_id)='owner');

CREATE FUNCTION private.can_read_execution(target_company uuid,target_execution uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select private.can_manage_agents(target_company) and exists(select 1 from public.agent_executions e where e.company_id=target_company and e.id=target_execution
  and private.can_read_message(e.company_id,e.question_id,auth.uid())
  and (e.visibility='all' or e.requested_by=auth.uid())
  and (e.response_id is null or private.can_read_message(e.company_id,e.response_id,auth.uid()))
  and not exists(select 1 from unnest(e.used_chunk_ids||e.excluded_chunk_ids) chunk where not exists(
   select 1 from public.document_chunks c join public.document_versions v on v.company_id=c.company_id and v.id=c.version_id
    where c.company_id=e.company_id and c.id=chunk and private.can_read_document_as(e.company_id,v.document_id,array[auth.uid()])))
  and not exists(select 1 from unnest(e.history_message_ids) m where not private.can_read_message(e.company_id,m,auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.can_read_execution(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.can_read_execution(uuid,uuid) TO authenticated;
CREATE POLICY execution_read ON public.agent_executions FOR SELECT TO authenticated USING(private.can_read_execution(company_id,id));

CREATE FUNCTION public.ensure_company_budget(target_company uuid,initial_limit bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 insert into public.company_token_budgets(company_id,monthly_limit) values(target_company,initial_limit) on conflict do nothing;
end;
$$;
REVOKE ALL ON FUNCTION public.ensure_company_budget(uuid,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_company_budget(uuid,bigint) TO service_role;
CREATE FUNCTION public.set_company_budget(target_company uuid,new_limit bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 if private.company_role(target_company) is distinct from 'owner' then raise exception 'Owner required' using errcode='42501'; end if;
 insert into public.company_token_budgets(company_id,monthly_limit) values(target_company,new_limit)
 on conflict(company_id) do update set monthly_limit=excluded.monthly_limit;
end;
$$;
REVOKE ALL ON FUNCTION public.set_company_budget(uuid,bigint) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.set_company_budget(uuid,bigint) TO authenticated;

CREATE FUNCTION private.execution_audience(e public.agent_executions) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select case when e.visibility='private' then array[e.requested_by] else
  array(select user_id from public.conversation_members where company_id=e.company_id and conversation_id=e.conversation_id order by user_id) end;
$$;
CREATE FUNCTION private.execution_available(e public.agent_executions) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select e.outcome is null and not e.cancel_requested and e.created_at>clock_timestamp()-interval '3 minutes'
  and private.is_conversation_member(e.company_id,e.conversation_id,e.requested_by)
  and private.can_read_message(e.company_id,e.question_id,e.requested_by)
  and exists(select 1 from public.messages where company_id=e.company_id and id=e.question_id and deleted_at is null)
  and exists(select 1 from public.agent_versions where company_id=e.company_id and id=e.agent_version_id and status='published')
  and exists(select 1 from public.conversations c where c.company_id=e.company_id and c.id=e.conversation_id and c.status='active' and
   ((c.kind='personal' and c.personal_agent_id=e.agent_id) or (c.kind='room' and exists(select 1 from public.conversation_agents a where a.company_id=e.company_id and a.conversation_id=e.conversation_id and a.agent_id=e.agent_id))));
$$;
REVOKE ALL ON FUNCTION private.execution_audience(public.agent_executions),private.execution_available(public.agent_executions) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.begin_agent_execution(target_company uuid,target_question uuid,target_agent uuid,actor uuid,reservation integer,initial_limit bigint,retrying boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare q public.messages; c public.conversations; v public.agent_versions; prior public.agent_executions;
 result uuid; month_start date:=date_trunc('month',now() at time zone 'UTC')::date; ceiling bigint; usage public.monthly_token_usage;
 refusal text; why text; response uuid; everyone uuid[]; public_question boolean;
begin
 if reservation<>70000 or actor is null or not private.can_read_message(target_company,target_question,actor) then raise exception 'Response unavailable' using errcode='42501'; end if;
 select * into q from public.messages where company_id=target_company and id=target_question and author_id=actor and author_type='person' and deleted_at is null for update;
 if not found or not target_agent=any(q.called_agent_ids) then raise exception 'Response unavailable' using errcode='42501'; end if;
 select * into c from public.conversations where company_id=target_company and id=q.conversation_id for update;
 if not private.is_conversation_member(target_company,c.id,actor) or c.status<>'active' then raise exception 'Response unavailable' using errcode='42501'; end if;
 select * into prior from public.agent_executions where company_id=target_company and question_id=q.id and agent_id=target_agent
  order by (outcome='completed' or outcome is null) desc,created_at desc limit 1;
 if found then
  if prior.outcome='completed' then return jsonb_build_object('state','existing'); end if;
  if prior.outcome is null then
   if prior.created_at>clock_timestamp()-interval '3 minutes' then return jsonb_build_object('state','busy'); end if;
   perform public.finish_agent_execution(prior.id,'failed',null,null,null,null,'La risposta si è interrotta prima del salvataggio. Riprova.');
   prior.reason:='La risposta si è interrotta prima del salvataggio. Riprova.';
  end if;
  if not retrying then return jsonb_build_object('state','refused','reason',prior.reason); end if;
 end if;
 insert into public.company_token_budgets(company_id,monthly_limit) values(target_company,initial_limit) on conflict do nothing;
 select monthly_limit into ceiling from public.company_token_budgets where company_id=target_company for update;
 insert into public.monthly_token_usage(company_id,month) values(target_company,month_start) on conflict do nothing;
 select * into usage from public.monthly_token_usage where company_id=target_company and month=month_start for update;
 if usage.used_tokens+usage.reserved_tokens+reservation>ceiling then
  refusal:='refused_budget';why:='Il tetto mensile dei consumi è raggiunto o non basta per questa risposta. Chiedi al titolare di aumentarlo.';
 else
  -- La versione viene scelta dopo la verifica del tetto.
  select * into v from public.agent_versions where company_id=target_company and agent_id=target_agent and status='published';
  if not found then refusal:='refused_no_version';why:='Questo agente non ha una versione pubblicata. Chiedi a chi lo gestisce.';
  elsif (c.kind='room' and not exists(select 1 from public.conversation_agents where company_id=target_company and conversation_id=c.id and agent_id=target_agent))
    or (c.kind='personal' and c.personal_agent_id is distinct from target_agent) then
   refusal:='failed';why:='L’agente non è più presente nella conversazione.';
  end if;
 end if;
 everyone:=array(select user_id from public.conversation_members where company_id=target_company and conversation_id=c.id);
 public_question:=not exists(select 1 from unnest(everyone) p where not private.can_read_message(target_company,q.id,p));
 insert into public.agent_executions(company_id,conversation_id,question_id,agent_id,agent_version_id,requested_by,requested_level,usage_month,reserved_tokens,outcome,reason,finished_at,duration_ms)
 values(target_company,c.id,q.id,target_agent,v.id,actor,v.model_level,month_start,case when refusal is null then reservation else 0 end,refusal,why,case when refusal is not null then clock_timestamp() end,case when refusal is not null then 0 end) returning id into result;
 if refusal is not null then
  insert into public.messages(company_id,conversation_id,author_type,author_name,body,visibility,recipient_id)
   values(target_company,c.id,'system','Sistema',why,'private',actor) returning id into response;
  update public.agent_executions set response_id=response where id=result;
  return jsonb_build_object('state','refused','reason',why);
 end if;
 update public.monthly_token_usage set reserved_tokens=reserved_tokens+reservation where company_id=target_company and month=month_start;
 return jsonb_build_object('state','started','id',result,'versionId',v.id,'instructions',v.instructions,'level',v.model_level,'kind',c.kind,'publicQuestion',public_question,'agentName',(select name from public.agents where id=target_agent));
end;
$$;
REVOKE ALL ON FUNCTION public.begin_agent_execution(uuid,uuid,uuid,uuid,integer,bigint,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.begin_agent_execution(uuid,uuid,uuid,uuid,integer,bigint,boolean) TO service_role;
