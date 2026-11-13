-- Il ruolo amministrativo non concede accesso ai contenuti. Il titolare lo ha sempre.
ALTER TABLE public.memberships ADD COLUMN can_manage_agents boolean NOT NULL DEFAULT false;
-- Il permesso si concede agli altri: un amministratore non abilita da sé
-- l'accesso ai contenuti. Il titolare lo possiede a prescindere dal segnaposto.
CREATE FUNCTION private.guard_agent_permission() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
begin
  if new.can_manage_agents is distinct from old.can_manage_agents
    and new.user_id = auth.uid() and old.role <> 'owner' then
    raise exception 'Another administrator must grant this permission' using errcode = '42501';
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.guard_agent_permission() FROM PUBLIC;
CREATE TRIGGER guard_agent_permission BEFORE UPDATE OF can_manage_agents ON public.memberships
FOR EACH ROW EXECUTE FUNCTION private.guard_agent_permission();

CREATE FUNCTION private.can_manage_agents(target_company uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select exists (select 1 from public.memberships where company_id = target_company
    and user_id = (select auth.uid()) and (role = 'owner' or can_manage_agents));
$$;
REVOKE ALL ON FUNCTION private.can_manage_agents(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_manage_agents(uuid) TO authenticated;

CREATE TABLE public.agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  role text NOT NULL CHECK (length(btrim(role)) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  origin text NOT NULL DEFAULT 'custom' CHECK (origin IN ('standard', 'adapted', 'custom')),
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id)
);
CREATE TABLE public.agent_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
  agent_id uuid NOT NULL,
  version_number integer NOT NULL CHECK (version_number > 0),
  instructions text NOT NULL DEFAULT '' CHECK (length(instructions) <= 50000),
  model_level text NOT NULL DEFAULT 'standard' CHECK (model_level IN ('standard', 'advanced')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'previous')),
  change_note text NOT NULL DEFAULT '' CHECK (length(change_note) <= 1000),
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  published_by uuid REFERENCES public.profiles(id),
  FOREIGN KEY (company_id, agent_id) REFERENCES public.agents(company_id, id) ON DELETE CASCADE,
  UNIQUE (company_id, agent_id, version_number),
  CHECK ((status = 'draft' AND published_at IS NULL AND published_by IS NULL)
    OR (status <> 'draft' AND published_at IS NOT NULL AND published_by IS NOT NULL))
);
CREATE UNIQUE INDEX agent_one_draft ON public.agent_versions(company_id, agent_id) WHERE status = 'draft';
CREATE UNIQUE INDEX agent_one_published ON public.agent_versions(company_id, agent_id) WHERE status = 'published';
CREATE INDEX agents_company ON public.agents(company_id);
CREATE INDEX agent_versions_agent ON public.agent_versions(company_id, agent_id);
ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_versions ENABLE ROW LEVEL SECURITY;

-- La visibilità della scheda non espone né istruzioni né metadati delle versioni.
CREATE FUNCTION private.agent_is_published(target_company uuid, target_agent uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select private.is_member(target_company) and exists (select 1 from public.agent_versions
    where company_id = target_company and agent_id = target_agent and status = 'published');
$$;
REVOKE ALL ON FUNCTION private.agent_is_published(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.agent_is_published(uuid, uuid) TO authenticated;
CREATE POLICY agents_read ON public.agents FOR SELECT TO authenticated USING (
  (select private.is_member(company_id)) AND
  ((select private.can_manage_agents(company_id)) OR private.agent_is_published(company_id, id)));
CREATE POLICY agent_versions_read ON public.agent_versions FOR SELECT TO authenticated
  USING ((select private.can_manage_agents(company_id)));
CREATE POLICY agent_versions_update ON public.agent_versions FOR UPDATE TO authenticated
  USING ((select private.can_manage_agents(company_id))) WITH CHECK ((select private.can_manage_agents(company_id)));
REVOKE ALL ON public.agents, public.agent_versions FROM anon, authenticated;
GRANT SELECT (id, company_id, name, role, description) ON public.agents TO authenticated;
GRANT SELECT ON public.agent_versions TO authenticated;
GRANT UPDATE (instructions, model_level, change_note) ON public.agent_versions TO authenticated;

-- Nessuna cancellazione dello storico, anche per cascata da agente o azienda.
CREATE FUNCTION private.guard_agent_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Versions cannot be deleted' using errcode = 'KA003';
  end if;
  if (new.id, new.company_id, new.agent_id, new.version_number, new.created_by, new.created_at)
    is distinct from (old.id, old.company_id, old.agent_id, old.version_number, old.created_by, old.created_at) then
    raise exception 'Version identity is immutable' using errcode = 'KA002';
  end if;
  if old.status <> 'draft' and (new.instructions, new.model_level, new.change_note)
    is distinct from (old.instructions, old.model_level, old.change_note) then
    raise exception 'Published content is immutable' using errcode = 'KA002';
  end if;
  -- Solo le funzioni private, eseguite dal proprietario del database, cambiano stato.
  if (new.status, new.published_at, new.published_by) is distinct from (old.status, old.published_at, old.published_by)
    and current_user <> 'postgres' then
    raise exception 'Use the release function' using errcode = '42501';
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.guard_agent_version() FROM PUBLIC;
CREATE TRIGGER guard_agent_version BEFORE UPDATE OR DELETE ON public.agent_versions
FOR EACH ROW EXECUTE FUNCTION private.guard_agent_version();

CREATE FUNCTION private.create_agent(target_company uuid, agent_name text, agent_role text, agent_description text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare result uuid;
begin
  if NOT private.can_manage_agents(target_company) then raise exception 'Agent permission required' using errcode = '42501'; end if;
  insert into public.agents(company_id, name, role, description, created_by)
    values(target_company, btrim(agent_name), btrim(agent_role), btrim(agent_description), auth.uid()) returning id into result;
  insert into public.agent_versions(company_id, agent_id, version_number, created_by)
    values(target_company, result, 1, auth.uid());
  return result;
end;
$$;
CREATE FUNCTION private.create_agent_draft(target_company uuid, target_agent uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare result uuid; published public.agent_versions; next_number integer;
begin
  if NOT private.can_manage_agents(target_company) then raise exception 'Agent permission required' using errcode = '42501'; end if;
  perform 1 from public.agents where company_id = target_company and id = target_agent for update;
  if not found then raise exception 'Agent not found' using errcode = '42501'; end if;
  select id into result from public.agent_versions where company_id = target_company and agent_id = target_agent and status = 'draft';
  if result is not null then return result; end if;
  select * into published from public.agent_versions where company_id = target_company and agent_id = target_agent and status = 'published';
  select coalesce(max(version_number), 0) + 1 into next_number from public.agent_versions where company_id = target_company and agent_id = target_agent;
  insert into public.agent_versions(company_id, agent_id, version_number, instructions, model_level, change_note, created_by)
    values(target_company, target_agent, next_number, coalesce(published.instructions, ''), coalesce(published.model_level, 'standard'), coalesce(published.change_note, ''), auth.uid()) returning id into result;
  return result;
end;
$$;

-- Unico punto di decisione della pubblicazione. Il passo 0.6 aggiungerà qui
-- la verifica delle prove bloccanti della versione esatta, nella stessa transazione.
CREATE FUNCTION private.agent_version_can_publish(target_company uuid, target_agent uuid, target_version uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$ select true; $$;
REVOKE ALL ON FUNCTION private.agent_version_can_publish(uuid, uuid, uuid) FROM PUBLIC;
CREATE FUNCTION private.release_agent_version(target_company uuid, target_agent uuid, target_version uuid, restoring boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare candidate public.agent_versions;
begin
  if NOT private.can_manage_agents(target_company) then raise exception 'Agent permission required' using errcode = '42501'; end if;
  -- Serializza pubblicazione, ritiro e creazione della prossima bozza per agente.
  perform 1 from public.agents where company_id = target_company and id = target_agent for update;
  if not found then raise exception 'Agent not found' using errcode = '42501'; end if;
  select * into candidate from public.agent_versions where company_id = target_company and agent_id = target_agent and id = target_version for update;
  if not found or candidate.status <> (case when restoring then 'previous' else 'draft' end) then
    raise exception 'Version is no longer available for this action' using errcode = 'KA001';
  end if;
  if NOT private.agent_version_can_publish(target_company, target_agent, target_version) then
    raise exception 'Publication checks failed' using errcode = 'KA004';
  end if;
  update public.agent_versions set status = 'previous' where company_id = target_company and agent_id = target_agent and status = 'published';
  update public.agent_versions set status = 'published', published_at = coalesce(published_at, now()), published_by = coalesce(published_by, auth.uid()) where id = target_version;
  update public.agents set updated_at = now() where id = target_agent;
end;
$$;

CREATE FUNCTION public.create_agent(target_company uuid, agent_name text, agent_role text, agent_description text DEFAULT '') RETURNS uuid
LANGUAGE sql SET search_path = '' AS $$ select private.create_agent(target_company, agent_name, agent_role, agent_description); $$;
CREATE FUNCTION public.create_agent_draft(target_company uuid, target_agent uuid) RETURNS uuid
LANGUAGE sql SET search_path = '' AS $$ select private.create_agent_draft(target_company, target_agent); $$;
CREATE FUNCTION public.publish_agent_version(target_company uuid, target_agent uuid, target_version uuid) RETURNS void
LANGUAGE sql SET search_path = '' AS $$ select private.release_agent_version(target_company, target_agent, target_version, false); $$;
CREATE FUNCTION public.restore_agent_version(target_company uuid, target_agent uuid, target_version uuid) RETURNS void
LANGUAGE sql SET search_path = '' AS $$ select private.release_agent_version(target_company, target_agent, target_version, true); $$;

REVOKE ALL ON FUNCTION private.create_agent(uuid,text,text,text), private.create_agent_draft(uuid,uuid), private.release_agent_version(uuid,uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.create_agent(uuid,text,text,text), private.create_agent_draft(uuid,uuid), private.release_agent_version(uuid,uuid,uuid,boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.create_agent(uuid,text,text,text), public.create_agent_draft(uuid,uuid), public.publish_agent_version(uuid,uuid,uuid), public.restore_agent_version(uuid,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_agent(uuid,text,text,text), public.create_agent_draft(uuid,uuid), public.publish_agent_version(uuid,uuid,uuid), public.restore_agent_version(uuid,uuid,uuid) TO authenticated;
