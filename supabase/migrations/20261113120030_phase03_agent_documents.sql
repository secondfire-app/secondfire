CREATE FUNCTION private.guard_agent_document() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
declare version_status text;
begin
  select status into version_status from public.agent_versions where company_id=coalesce(new.company_id,old.company_id)
    and id=coalesce(new.agent_version_id,old.agent_version_id) for update;
  if version_status is distinct from 'draft' then raise exception 'Published documents are immutable' using errcode='KA002'; end if;
  return coalesce(new,old);
end;
$$;
REVOKE ALL ON FUNCTION private.guard_agent_document() FROM PUBLIC;
CREATE TRIGGER guard_agent_document BEFORE INSERT OR UPDATE OR DELETE ON public.agent_version_documents FOR EACH ROW EXECUTE FUNCTION private.guard_agent_document();
CREATE FUNCTION private.set_agent_document(target_company uuid,target_version uuid,target_document uuid,assigned boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  if not private.can_manage_agents(target_company) or (assigned and not private.can_read_document(target_company,target_document)) then
    raise exception 'Agent and document permission required' using errcode='42501';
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
CREATE FUNCTION public.set_agent_document(target_company uuid,target_version uuid,target_document uuid,assigned boolean) RETURNS void
LANGUAGE sql SET search_path = '' AS $$ select private.set_agent_document(target_company,target_version,target_document,assigned); $$;
REVOKE ALL ON FUNCTION private.set_agent_document(uuid,uuid,uuid,boolean),public.set_agent_document(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.set_agent_document(uuid,uuid,uuid,boolean),public.set_agent_document(uuid,uuid,uuid,boolean) TO authenticated;
CREATE OR REPLACE FUNCTION private.agent_version_fingerprint(target_company uuid,target_version uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  select encode(extensions.digest(jsonb_build_array(v.instructions,v.model_level,v.change_note,
    (select coalesce(jsonb_agg(d.document_id order by d.document_id),'[]') from public.agent_version_documents d where d.company_id=target_company and d.agent_version_id=v.id))::text,'sha256'),'hex')
    from public.agent_versions v where v.company_id=target_company and v.id=target_version;
$$;
-- Contenuto e impronta sono letti nella stessa fotografia del database.
CREATE FUNCTION public.agent_workshop_versions(target_company uuid,target_agent uuid)
RETURNS TABLE(id uuid,company_id uuid,agent_id uuid,version_number integer,instructions text,model_level text,status text,change_note text,created_by uuid,created_at timestamptz,published_at timestamptz,published_by uuid,fingerprint text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  select v.id,v.company_id,v.agent_id,v.version_number,v.instructions,v.model_level,v.status,v.change_note,v.created_by,v.created_at,v.published_at,v.published_by,private.agent_version_fingerprint(v.company_id,v.id)
    from public.agent_versions v where v.company_id=target_company and v.agent_id=target_agent order by v.version_number desc;
$$;
REVOKE ALL ON FUNCTION public.agent_workshop_versions(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.agent_workshop_versions(uuid,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION private.create_agent_draft(target_company uuid,target_agent uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare result uuid; published public.agent_versions; next_number integer;
begin
  if NOT private.can_manage_agents(target_company) then raise exception 'Agent permission required' using errcode='42501'; end if;
  perform 1 from public.agents where company_id=target_company and id=target_agent for update;
  if not found then raise exception 'Agent not found' using errcode='42501'; end if;
  select id into result from public.agent_versions where company_id=target_company and agent_id=target_agent and status='draft';
  if result is not null then return result; end if;
  select * into published from public.agent_versions where company_id=target_company and agent_id=target_agent and status='published';
  select coalesce(max(version_number),0)+1 into next_number from public.agent_versions where company_id=target_company and agent_id=target_agent;
  insert into public.agent_versions(company_id,agent_id,version_number,instructions,model_level,change_note,created_by)
    values(target_company,target_agent,next_number,coalesce(published.instructions,''),coalesce(published.model_level,'standard'),'',auth.uid()) returning id into result;
  insert into public.agent_version_documents(company_id,agent_version_id,document_id)
    select target_company,result,document_id from public.agent_version_documents where company_id=target_company and agent_version_id=published.id;
  return result;
end;
$$;
