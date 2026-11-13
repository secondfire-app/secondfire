-- Le assegnazioni ai reparti concedono accesso ai documenti: nessuna autoassegnazione.
ALTER TABLE public.departments ADD COLUMN is_reserved boolean NOT NULL DEFAULT false;
CREATE TABLE public.access_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  actor_id uuid,
  actor_name text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('department_member_added','department_member_changed','department_member_removed','department_reservation_changed','document_access_changed','agent_permission_granted','agent_permission_revoked')),
  user_id uuid,
  department_id uuid,
  document_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  details jsonb NOT NULL DEFAULT '{}'
);
-- Identificativi e nomi sono fotografie storiche, senza FK agli account eliminabili.
CREATE INDEX access_events_company_date ON public.access_events(company_id,occurred_at DESC);
ALTER TABLE public.access_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.access_events FROM anon,authenticated,service_role;
GRANT SELECT ON public.access_events TO authenticated;
CREATE POLICY access_events_read ON public.access_events FOR SELECT TO authenticated
USING ((SELECT private.company_role(company_id))='owner');
INSERT INTO public.access_events(id,company_id,actor_id,actor_name,event_type,document_id,occurred_at,details)
SELECT e.id,e.company_id,e.changed_by,coalesce(p.display_name,'Utente eliminato'),'document_access_changed',e.document_id,e.changed_at,
  jsonb_build_object('before',e.previous_access,'after',e.next_access)
FROM public.document_access_events e LEFT JOIN public.profiles p ON p.id=e.changed_by;

CREATE FUNCTION private.record_access_event(target_company uuid,event_kind text,target_user uuid,target_department uuid,target_document uuid,event_details jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
  -- Le eliminazioni amministrative dell'intera azienda sono fuori dal prodotto corrente.
  if not exists(select 1 from public.companies where company_id=target_company) then return; end if;
  insert into public.access_events(company_id,actor_id,actor_name,event_type,user_id,department_id,document_id,details)
  values(target_company,auth.uid(),coalesce((select display_name from public.profiles where id=auth.uid()),'Sistema'),event_kind,target_user,target_department,target_document,event_details);
end;
$$;
CREATE FUNCTION private.guard_access_event() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
begin raise exception 'Access history is immutable' using errcode='KM006'; end;
$$;
CREATE TRIGGER guard_access_event BEFORE UPDATE OR DELETE ON public.access_events FOR EACH ROW EXECUTE FUNCTION private.guard_access_event();
CREATE TRIGGER guard_access_event_truncate BEFORE TRUNCATE ON public.access_events FOR EACH STATEMENT EXECUTE FUNCTION private.guard_access_event();

CREATE FUNCTION private.guard_department_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare target public.departments; actor public.company_role;
begin
  if tg_op='DELETE' then target:=old; else target:=new; end if;
  actor:=private.company_role(target.company_id);
  if auth.uid() is not null and (actor is null or actor not in ('owner','admin')) then raise exception 'Company management permission required' using errcode='42501'; end if;
  if auth.uid() is not null and actor is distinct from 'owner'::public.company_role and
    ((tg_op='INSERT' and new.is_reserved) or (tg_op='UPDATE' and new.is_reserved is distinct from old.is_reserved) or (tg_op='DELETE' and old.is_reserved)) then
    raise exception 'Only the owner manages reserved departments' using errcode='KM005';
  end if;
  if tg_op='UPDATE' and (new.id<>old.id or new.company_id<>old.company_id) then raise exception 'Department identity is immutable' using errcode='42501'; end if;
  if (tg_op='INSERT' and new.is_reserved) or (tg_op='UPDATE' and new.is_reserved is distinct from old.is_reserved) then
    perform private.record_access_event(target.company_id,'department_reservation_changed',null,target.id,null,jsonb_build_object('name',target.name,'reserved',target.is_reserved));
  end if;
  return target;
end;
$$;
CREATE TRIGGER guard_department_access BEFORE INSERT OR UPDATE OR DELETE ON public.departments FOR EACH ROW EXECUTE FUNCTION private.guard_department_access();

CREATE FUNCTION private.guard_department_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare target public.department_members; reserved boolean; actor public.company_role;
begin
  if tg_op='DELETE' then target:=old; else target:=new; end if;
  -- Blocca la riga del reparto: la scelta riservato non può correre con un'assegnazione.
  select is_reserved into reserved from public.departments where company_id=target.company_id and id=target.department_id for update;
  actor:=private.company_role(target.company_id);
  if auth.uid() is not null and (actor is null or actor not in ('owner','admin')) then raise exception 'Company management permission required' using errcode='42501'; end if;
  if auth.uid() is not null and actor is distinct from 'owner'::public.company_role then
    if target.user_id=auth.uid() or (tg_op='UPDATE' and old.user_id=auth.uid()) then raise exception 'An administrator cannot change their own assignment' using errcode='KM004'; end if;
    if reserved then raise exception 'Only the owner manages reserved departments' using errcode='KM005'; end if;
  end if;
  if tg_op='UPDATE' and (new.company_id<>old.company_id or new.department_id<>old.department_id or new.user_id<>old.user_id) then
    raise exception 'Assignment identity is immutable' using errcode='42501';
  end if;
  return target;
end;
$$;
CREATE TRIGGER guard_department_assignment BEFORE INSERT OR UPDATE OR DELETE ON public.department_members FOR EACH ROW EXECUTE FUNCTION private.guard_department_assignment();
CREATE FUNCTION private.audit_department_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare target public.department_members; event_kind text;
begin
  if tg_op='UPDATE' and new is not distinct from old then return new; end if;
  if tg_op='DELETE' then target:=old; event_kind:='department_member_removed';
  elsif tg_op='INSERT' then target:=new; event_kind:='department_member_added';
  else target:=new; event_kind:='department_member_changed'; end if;
  perform private.record_access_event(target.company_id,event_kind,target.user_id,target.department_id,null,
    jsonb_build_object('person',coalesce((select display_name from public.profiles where id=target.user_id),'Utente eliminato'),
    'department',(select name from public.departments where id=target.department_id),'is_head',target.is_head));
  return target;
end;
$$;
CREATE TRIGGER audit_department_assignment AFTER INSERT OR UPDATE OR DELETE ON public.department_members FOR EACH ROW EXECUTE FUNCTION private.audit_department_assignment();
CREATE FUNCTION private.audit_agent_permission() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare target public.memberships; enabled boolean;
begin
  if tg_op='DELETE' then target:=old; enabled:=false; if not old.can_manage_agents then return old; end if;
  else target:=new; enabled:=new.can_manage_agents;
    if (tg_op='INSERT' and not enabled) or (tg_op='UPDATE' and new.can_manage_agents=old.can_manage_agents) then return new; end if;
  end if;
  perform private.record_access_event(target.company_id,case when enabled then 'agent_permission_granted' else 'agent_permission_revoked' end,target.user_id,null,null,
    jsonb_build_object('person',coalesce((select display_name from public.profiles where id=target.user_id),'Utente eliminato')));
  return target;
end;
$$;
CREATE TRIGGER audit_agent_permission AFTER INSERT OR UPDATE OR DELETE ON public.memberships FOR EACH ROW EXECUTE FUNCTION private.audit_agent_permission();

CREATE OR REPLACE FUNCTION private.set_document_access(target_company uuid,target_document uuid, entries jsonb) RETURNS void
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
  perform private.record_access_event(target_company,'document_access_changed',null,null,target_document,
    jsonb_build_object('document',(select title from public.documents where id=target_document),'before',before_access,'after',entries));
end;
$$;
DROP TABLE public.document_access_events;
REVOKE ALL ON FUNCTION private.record_access_event(uuid,text,uuid,uuid,uuid,jsonb),private.guard_access_event(),private.guard_department_access(),private.guard_department_assignment(),private.audit_department_assignment(),private.audit_agent_permission() FROM PUBLIC,anon,authenticated,service_role;
-- Nessun TRUNCATE può aggirare le tracce delle assegnazioni e dei permessi.
REVOKE TRUNCATE ON public.department_members,public.departments,public.memberships FROM service_role;
