-- Il permesso sui contenuti può essere concesso e revocato soltanto dal titolare.
ALTER TABLE public.memberships
  ADD COLUMN agent_permission_granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN agent_permission_granted_at timestamptz;
CREATE OR REPLACE FUNCTION private.guard_agent_permission() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  if (tg_op = 'INSERT' and new.can_manage_agents) or
    (tg_op = 'UPDATE' and new.can_manage_agents is distinct from old.can_manage_agents) then
    if private.company_role(new.company_id) is distinct from 'owner'::public.company_role then
      raise exception 'Only an owner can grant agent permission' using errcode = 'KA007';
    end if;
    new.agent_permission_granted_by := case when new.can_manage_agents then auth.uid() end;
    new.agent_permission_granted_at := case when new.can_manage_agents then now() end;
  end if;
  return new;
end;
$$;
DROP TRIGGER guard_agent_permission ON public.memberships;
CREATE TRIGGER guard_agent_permission BEFORE INSERT OR UPDATE OF can_manage_agents ON public.memberships
FOR EACH ROW EXECUTE FUNCTION private.guard_agent_permission();
REVOKE UPDATE ON public.memberships FROM authenticated;
GRANT UPDATE (role, can_manage_agents) ON public.memberships TO authenticated;
REVOKE INSERT ON public.memberships FROM authenticated;

ALTER TABLE public.agents ALTER COLUMN created_by DROP NOT NULL,
  DROP CONSTRAINT agents_created_by_fkey,
  ADD FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.agent_versions ALTER COLUMN created_by DROP NOT NULL,
  DROP CONSTRAINT agent_versions_created_by_fkey,
  DROP CONSTRAINT agent_versions_published_by_fkey,
  DROP CONSTRAINT agent_versions_check,
  ADD FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD FOREIGN KEY (published_by) REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD CHECK ((status = 'draft' AND published_at IS NULL AND published_by IS NULL) OR (status <> 'draft' AND published_at IS NOT NULL)),
  ADD UNIQUE (company_id, id);

CREATE OR REPLACE FUNCTION private.guard_agent_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
begin
  if tg_op = 'DELETE' then raise exception 'Versions cannot be deleted' using errcode = 'KA003'; end if;
  if tg_op = 'INSERT' then
    perform 1 from public.agents where company_id = new.company_id and id = new.agent_id for update;
    if not found then raise exception 'Invalid agent' using errcode = '23503'; end if;
    if new.status <> 'draft' or new.published_at is not null or new.published_by is not null or
      new.version_number <> (select coalesce(max(version_number),0)+1 from public.agent_versions where company_id=new.company_id and agent_id=new.agent_id) then
      raise exception 'A version starts as the next draft' using errcode = 'KA005';
    end if;
    return new;
  end if;
  if (new.id, new.company_id, new.agent_id, new.version_number, new.created_at)
    is distinct from (old.id, old.company_id, old.agent_id, old.version_number, old.created_at) then
    raise exception 'Version identity is immutable' using errcode = 'KA002';
  end if;
  if new.created_by is distinct from old.created_by and not
    (new.created_by is null and not exists (select 1 from public.profiles where id=old.created_by)) then
    raise exception 'Version author is immutable' using errcode = 'KA002';
  end if;
  if old.status <> 'draft' and (new.instructions, new.model_level, new.change_note)
    is distinct from (old.instructions, old.model_level, old.change_note) then
    raise exception 'Published content is immutable' using errcode = 'KA002';
  end if;
  -- Solo le funzioni private, eseguite dal proprietario del database, cambiano stato.
  -- La cancellazione dell'autore è permessa solo dopo la rimozione del profilo.
  if (new.status, new.published_at, new.published_by) is distinct from (old.status, old.published_at, old.published_by)
    and current_user <> 'postgres' and not (new.status=old.status and new.published_at=old.published_at
      and new.published_by is null and not exists(select 1 from public.profiles where id=old.published_by)) then
    raise exception 'Use the release function' using errcode = '42501';
  end if;
  return new;
end;
$$;
DROP TRIGGER guard_agent_version ON public.agent_versions;
CREATE TRIGGER guard_agent_version BEFORE INSERT OR UPDATE OR DELETE ON public.agent_versions
FOR EACH ROW EXECUTE FUNCTION private.guard_agent_version();
REVOKE TRUNCATE ON public.agents, public.agent_versions FROM service_role;

CREATE TABLE public.agent_restorations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  agent_id uuid NOT NULL,
  from_version_id uuid NOT NULL,
  to_version_id uuid NOT NULL,
  restored_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  restored_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, agent_id) REFERENCES public.agents(company_id,id),
  FOREIGN KEY (company_id, from_version_id) REFERENCES public.agent_versions(company_id,id),
  FOREIGN KEY (company_id, to_version_id) REFERENCES public.agent_versions(company_id,id)
);
ALTER TABLE public.agent_restorations ENABLE ROW LEVEL SECURITY;
CREATE POLICY restorations_read ON public.agent_restorations FOR SELECT TO authenticated
  USING (private.can_manage_agents(company_id));
REVOKE ALL ON public.agent_restorations FROM anon, authenticated, service_role;
GRANT SELECT ON public.agent_restorations TO authenticated;

CREATE FUNCTION private.agent_version_fingerprint(target_company uuid, target_version uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  select encode(extensions.digest(jsonb_build_array(instructions,model_level,change_note)::text,'sha256'),'hex')
  from public.agent_versions where company_id=target_company and id=target_version;
$$;
CREATE FUNCTION public.agent_version_fingerprint(target_company uuid, target_version uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$ select private.agent_version_fingerprint(target_company,target_version); $$;
REVOKE ALL ON FUNCTION private.agent_version_fingerprint(uuid,uuid), public.agent_version_fingerprint(uuid,uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION private.agent_version_fingerprint(uuid,uuid), public.agent_version_fingerprint(uuid,uuid) TO authenticated;

DROP FUNCTION public.publish_agent_version(uuid,uuid,uuid);
DROP FUNCTION public.restore_agent_version(uuid,uuid,uuid);
DROP FUNCTION private.release_agent_version(uuid,uuid,uuid,boolean);
CREATE FUNCTION private.release_agent_version(target_company uuid, target_agent uuid, target_version uuid, restoring boolean, expected_fingerprint text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare candidate public.agent_versions; previous_id uuid;
begin
  if NOT private.can_manage_agents(target_company) then raise exception 'Agent permission required' using errcode = '42501'; end if;
  -- Serializza pubblicazione, ritiro e creazione della prossima bozza per agente.
  perform 1 from public.agents where company_id=target_company and id=target_agent for update;
  if not found then raise exception 'Agent not found' using errcode = '42501'; end if;
  select * into candidate from public.agent_versions where company_id=target_company and agent_id=target_agent and id=target_version for update;
  if not found or candidate.status <> (case when restoring then 'previous' else 'draft' end) then
    raise exception 'Version is no longer available for this action' using errcode = 'KA001';
  end if;
  if not restoring and expected_fingerprint is distinct from private.agent_version_fingerprint(target_company,target_version) then
    raise exception 'The draft changed after it was read' using errcode = 'KA006';
  end if;
  if NOT private.agent_version_can_publish(target_company,target_agent,target_version) then
    raise exception 'Publication checks failed' using errcode = 'KA004';
  end if;
  select id into previous_id from public.agent_versions where company_id=target_company and agent_id=target_agent and status='published';
  update public.agent_versions set status='previous' where company_id=target_company and agent_id=target_agent and status='published';
  update public.agent_versions set status='published', published_at=coalesce(published_at,now()), published_by=coalesce(published_by,auth.uid()) where id=target_version;
  update public.agents set updated_at=now() where id=target_agent;
  if restoring then
    insert into public.agent_restorations(company_id,agent_id,from_version_id,to_version_id,restored_by)
      values(target_company,target_agent,previous_id,target_version,auth.uid());
  end if;
end;
$$;
CREATE FUNCTION public.publish_agent_version(target_company uuid, target_agent uuid, target_version uuid, expected_fingerprint text) RETURNS void
LANGUAGE sql SET search_path = '' AS $$ select private.release_agent_version(target_company,target_agent,target_version,false,expected_fingerprint); $$;
CREATE FUNCTION public.restore_agent_version(target_company uuid, target_agent uuid, target_version uuid) RETURNS void
LANGUAGE sql SET search_path = '' AS $$ select private.release_agent_version(target_company,target_agent,target_version,true,null); $$;
REVOKE ALL ON FUNCTION private.release_agent_version(uuid,uuid,uuid,boolean,text), public.publish_agent_version(uuid,uuid,uuid,text), public.restore_agent_version(uuid,uuid,uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION private.release_agent_version(uuid,uuid,uuid,boolean,text), public.publish_agent_version(uuid,uuid,uuid,text), public.restore_agent_version(uuid,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.create_agent_draft(target_company uuid, target_agent uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare result uuid; published public.agent_versions; next_number integer;
begin
  if NOT private.can_manage_agents(target_company) then raise exception 'Agent permission required' using errcode = '42501'; end if;
  perform 1 from public.agents where company_id=target_company and id=target_agent for update;
  if not found then raise exception 'Agent not found' using errcode = '42501'; end if;
  select id into result from public.agent_versions where company_id=target_company and agent_id=target_agent and status='draft';
  if result is not null then return result; end if;
  select * into published from public.agent_versions where company_id=target_company and agent_id=target_agent and status='published';
  select coalesce(max(version_number),0)+1 into next_number from public.agent_versions where company_id=target_company and agent_id=target_agent;
  insert into public.agent_versions(company_id,agent_id,version_number,instructions,model_level,change_note,created_by)
    values(target_company,target_agent,next_number,coalesce(published.instructions,''),coalesce(published.model_level,'standard'),'',auth.uid()) returning id into result;
  return result;
end;
$$;
CREATE POLICY agents_update ON public.agents FOR UPDATE TO authenticated
  USING (private.can_manage_agents(company_id)) WITH CHECK (private.can_manage_agents(company_id));
GRANT UPDATE (name,role,description) ON public.agents TO authenticated;
CREATE FUNCTION private.agent_origin(target_company uuid, target_agent uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select origin from public.agents where company_id=target_company and id=target_agent and private.can_manage_agents(target_company);
$$;
CREATE FUNCTION public.agent_origin(target_company uuid, target_agent uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$ select private.agent_origin(target_company,target_agent); $$;
REVOKE ALL ON FUNCTION private.agent_origin(uuid,uuid), public.agent_origin(uuid,uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION private.agent_origin(uuid,uuid), public.agent_origin(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.guard_first_password() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  if new.encrypted_password is distinct from old.encrypted_password
    and exists(select 1 from private.pending_passwords where user_id=new.id) then
    if exists(select 1 from public.memberships where user_id=new.id) then
      delete from private.pending_passwords where user_id=new.id;
    elsif old.email_confirmed_at is not null then
      raise exception 'Accept an invitation before choosing a password' using errcode = '42501';
    end if;
    -- La sola conferma Auth genera una password casuale: conserva il segnaposto
    -- finché manca un'appartenenza; non equivale alla scelta della prima password.
  end if;
  return new;
end;
$$;
CREATE OR REPLACE FUNCTION private.clean_revoked_invitee() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare invitee uuid;
begin
  select id into invitee from auth.users u where lower(email)=lower(old.email) and invited_at is not null
    and (email_confirmed_at is null or exists(select 1 from private.pending_passwords where user_id=u.id)) for update;
  if invitee is not null and not exists(select 1 from public.memberships where user_id=invitee)
    and not exists(select 1 from public.invitations where lower(email)=lower(old.email) and expires_at>now()) then
    delete from auth.users where id=invitee;
  end if;
  return old;
end;
$$;
