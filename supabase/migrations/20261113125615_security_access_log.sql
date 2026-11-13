-- Rilettura di sicurezza del passo 0.3: il registro degli accessi riporta soltanto
-- valori letti dal database, mai il contenuto inviato dal client, e registra ogni
-- accesso tolto, qualunque ne sia la causa.
ALTER TABLE public.access_events DROP CONSTRAINT access_events_event_type_check;
ALTER TABLE public.access_events ADD CONSTRAINT access_events_event_type_check CHECK (event_type IN (
  'department_created','department_deleted','department_member_added','department_member_changed','department_member_removed',
  'department_reservation_changed','document_access_changed','document_access_removed','agent_permission_granted','agent_permission_revoked'));

-- Validazione rigida di ogni voce: tipo, identificativi veri, livello, nessuna chiave sconosciuta.
-- Restituisce l'elenco normalizzato (identificativi in minuscolo, livello esplicito).
CREATE FUNCTION private.validated_document_access(entries jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
declare
  entry jsonb; kind text; level text; department text; person text; normalized jsonb; result jsonb := '[]'::jsonb;
  uuid_pattern constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if entries is null or jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries) > 100 then
    raise exception 'Invalid access list' using errcode = 'KD001';
  end if;
  for entry in select value from jsonb_array_elements(entries) loop
    if jsonb_typeof(entry) is distinct from 'object'
      or exists(select 1 from jsonb_object_keys(entry) key where key not in ('kind','access_level','department_id','user_id'))
      or jsonb_typeof(entry->'kind') is distinct from 'string' then
      raise exception 'Invalid access entry' using errcode = 'KD001';
    end if;
    kind := entry->>'kind';
    if entry ? 'access_level' and (jsonb_typeof(entry->'access_level') is distinct from 'string' or entry->>'access_level' not in ('read','write')) then
      raise exception 'Invalid access level' using errcode = 'KD001';
    end if;
    level := coalesce(entry->>'access_level','read');
    department := null; person := null;
    if kind = 'company' and not (entry ? 'department_id' or entry ? 'user_id') then null;
    elsif kind = 'department' and not entry ? 'user_id' and jsonb_typeof(entry->'department_id') = 'string' and entry->>'department_id' ~ uuid_pattern then
      department := (entry->>'department_id')::uuid::text;
    elsif kind = 'person' and not entry ? 'department_id' and jsonb_typeof(entry->'user_id') = 'string' and entry->>'user_id' ~ uuid_pattern then
      person := (entry->>'user_id')::uuid::text;
    else
      raise exception 'Invalid access entry' using errcode = 'KD001';
    end if;
    normalized := jsonb_build_object('kind',kind,'department_id',department,'user_id',person);
    if result @> jsonb_build_array(normalized) then raise exception 'Duplicate access entry' using errcode = 'KD001'; end if;
    result := result || jsonb_build_array(normalized || jsonb_build_object('access_level',level));
  end loop;
  return result;
end;
$$;
-- Fotografia unica degli accessi salvati, usata per il prima e per il dopo.
CREATE FUNCTION private.document_access_snapshot(target_company uuid, target_document uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'access_level',access_level,'department_id',department_id,'user_id',user_id) order by kind,department_id,user_id),'[]')
  from public.document_access where company_id = target_company and document_id = target_document;
$$;

CREATE OR REPLACE FUNCTION private.set_document_access(target_company uuid,target_document uuid, entries jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare before_access jsonb; normalized jsonb;
begin
  perform 1 from public.documents where company_id=target_company and id=target_document for update;
  if not found or not private.can_edit_document(target_company,target_document) then raise exception 'Document access permission required' using errcode='42501'; end if;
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

-- Ogni riga di accesso tolta fuori da set_document_access lascia un evento.
CREATE FUNCTION private.audit_document_access_removal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare cause text := nullif(current_setting('koala.access_removal_cause',true),'');
begin
  if coalesce(current_setting('koala.document_access_write',true),'') = old.document_id::text then return old; end if;
  if cause is null then
    cause := case when not exists(select 1 from public.documents where company_id=old.company_id and id=old.document_id) then 'document_deleted' else 'other' end;
  end if;
  perform private.record_access_event(old.company_id,'document_access_removed',old.user_id,old.department_id,old.document_id,
    jsonb_strip_nulls(jsonb_build_object('cause',cause,
      'document',(select title from public.documents where company_id=old.company_id and id=old.document_id),
      'department',(select name from public.departments where company_id=old.company_id and id=old.department_id),
      'person',(select display_name from public.profiles where id=old.user_id))) ||
    jsonb_build_object('access',jsonb_build_object('kind',old.kind,'access_level',old.access_level,'department_id',old.department_id,'user_id',old.user_id)));
  return old;
end;
$$;
CREATE TRIGGER audit_document_access_removal AFTER DELETE ON public.document_access FOR EACH ROW EXECUTE FUNCTION private.audit_document_access_removal();

-- Toglie gli accessi prima della cascata, mentre nomi di reparto e persona sono ancora leggibili.
CREATE FUNCTION private.remove_document_access(target_company uuid, target_department uuid, target_user uuid, reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  perform set_config('koala.access_removal_cause',reason,true);
  if target_department is not null then
    delete from public.document_access where company_id=target_company and department_id=target_department;
  end if;
  if target_user is not null then
    delete from public.document_access where company_id=target_company and user_id=target_user;
  end if;
  perform set_config('koala.access_removal_cause','',true);
end;
$$;
CREATE FUNCTION private.remove_department_document_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  perform private.remove_document_access(old.company_id,old.id,null,'department_deleted');
  return old;
end;
$$;
-- Il nome inizia dopo guard_department_access: i permessi sono verificati prima.
CREATE TRIGGER remove_department_document_access BEFORE DELETE ON public.departments FOR EACH ROW EXECUTE FUNCTION private.remove_department_document_access();
CREATE FUNCTION private.remove_member_document_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  perform private.remove_document_access(old.company_id,null,old.user_id,'membership_removed');
  return old;
end;
$$;
-- Il nome inizia dopo guard_membership: l'ultimo titolare resta protetto prima di togliere accessi.
CREATE TRIGGER remove_member_document_access BEFORE DELETE ON public.memberships FOR EACH ROW EXECUTE FUNCTION private.remove_member_document_access();

-- Creazione, riservatezza ed eliminazione dei reparti finiscono nel registro, riservati compresi.
CREATE OR REPLACE FUNCTION private.guard_department_access() RETURNS trigger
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
  return target;
end;
$$;
CREATE FUNCTION private.audit_department() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare target public.departments; event_kind text;
begin
  if tg_op='DELETE' then target:=old; event_kind:='department_deleted';
  elsif tg_op='INSERT' then target:=new; event_kind:='department_created';
  elsif new.is_reserved is distinct from old.is_reserved then target:=new; event_kind:='department_reservation_changed';
  else return new; end if;
  perform private.record_access_event(target.company_id,event_kind,null,target.id,null,jsonb_build_object('name',target.name,'reserved',target.is_reserved));
  return target;
end;
$$;
CREATE TRIGGER audit_department AFTER INSERT OR UPDATE OR DELETE ON public.departments FOR EACH ROW EXECUTE FUNCTION private.audit_department();

-- Uscire dall'azienda toglie anche le assegnazioni ai reparti, riservati compresi.
-- Senza appartenenza la riga è rimossa dalla cascata: chi ha potuto togliere la
-- persona dall'azienda ha già superato RLS e guard_membership.
CREATE OR REPLACE FUNCTION private.guard_department_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare target public.department_members; reserved boolean; actor public.company_role;
begin
  if tg_op='DELETE' then target:=old; else target:=new; end if;
  if tg_op='DELETE' and not exists(select 1 from public.memberships where company_id=old.company_id and user_id=old.user_id) then
    return old;
  end if;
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

REVOKE ALL ON FUNCTION private.validated_document_access(jsonb), private.document_access_snapshot(uuid,uuid), private.audit_document_access_removal(),
  private.remove_document_access(uuid,uuid,uuid,text), private.remove_department_document_access(), private.remove_member_document_access(), private.audit_department()
  FROM PUBLIC, anon, authenticated, service_role;
