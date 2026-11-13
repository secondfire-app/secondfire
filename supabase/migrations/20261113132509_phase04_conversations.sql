-- Conversazioni: nessun ruolo aziendale concede lettura dei contenuti.
CREATE TABLE public.conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('personal','room')), title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 160),
 created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL, personal_agent_id uuid,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,id), FOREIGN KEY(company_id,personal_agent_id) REFERENCES public.agents(company_id,id),
 CHECK(kind='personal' OR personal_agent_id IS NULL)
);
CREATE TABLE public.conversation_members (
 company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE, conversation_id uuid NOT NULL, user_id uuid NOT NULL,
 joined_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(company_id,conversation_id,user_id),
 FOREIGN KEY(company_id,conversation_id) REFERENCES public.conversations(company_id,id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,user_id) REFERENCES public.memberships(company_id,user_id) ON DELETE CASCADE
);
CREATE INDEX conversation_members_person ON public.conversation_members(company_id,user_id);
CREATE TABLE public.conversation_agents (
 company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE, conversation_id uuid NOT NULL, agent_id uuid NOT NULL,
 added_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(company_id,conversation_id,agent_id),
 FOREIGN KEY(company_id,conversation_id) REFERENCES public.conversations(company_id,id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,agent_id) REFERENCES public.agents(company_id,id)
);
CREATE TABLE public.messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
 conversation_id uuid NOT NULL, author_type text NOT NULL CHECK(author_type IN ('person','agent','system')),
 author_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL, author_name text NOT NULL,
 body text CHECK(length(body) BETWEEN 1 AND 20000), created_at timestamptz NOT NULL DEFAULT clock_timestamp(), deleted_at timestamptz,
 visibility text NOT NULL DEFAULT 'all' CHECK(visibility IN ('all','private')), recipient_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 reply_to_id uuid, called_agent_ids uuid[] NOT NULL DEFAULT '{}', called_agent_names text[] NOT NULL DEFAULT '{}',
 FOREIGN KEY(company_id,conversation_id) REFERENCES public.conversations(company_id,id) ON DELETE CASCADE,
 UNIQUE(company_id,id), UNIQUE(company_id,conversation_id,id),
 FOREIGN KEY(company_id,conversation_id,reply_to_id) REFERENCES public.messages(company_id,conversation_id,id),
 CHECK((deleted_at IS NULL AND body IS NOT NULL) OR (deleted_at IS NOT NULL AND body IS NULL)),
 CHECK(visibility='private' OR recipient_id IS NULL), CHECK(cardinality(called_agent_ids)=cardinality(called_agent_names))
);
CREATE INDEX messages_conversation ON public.messages(company_id,conversation_id,created_at,id);
ALTER TABLE public.document_versions ADD CONSTRAINT document_versions_source_key UNIQUE(company_id,document_id,id);
ALTER TABLE public.document_chunks ADD CONSTRAINT document_chunks_source_key UNIQUE(company_id,version_id,id);
CREATE TABLE public.message_sources (
 company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE, message_id uuid NOT NULL, document_id uuid NOT NULL,
 version_id uuid NOT NULL, chunk_id uuid,
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), UNIQUE NULLS NOT DISTINCT(company_id,message_id,version_id,chunk_id),
 FOREIGN KEY(company_id,message_id) REFERENCES public.messages(company_id,id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,document_id,version_id) REFERENCES public.document_versions(company_id,document_id,id),
 FOREIGN KEY(company_id,version_id,chunk_id) REFERENCES public.document_chunks(company_id,version_id,id)
);
CREATE INDEX message_sources_document ON public.message_sources(company_id,document_id);
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conversations,public.conversation_members,public.conversation_agents,public.messages,public.message_sources FROM anon,authenticated,service_role;
GRANT SELECT ON public.conversations,public.conversation_members,public.conversation_agents,public.messages,public.message_sources TO authenticated;

CREATE FUNCTION private.is_conversation_member(target_company uuid,target_conversation uuid,person uuid DEFAULT auth.uid()) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select person IS NOT NULL AND EXISTS(select 1 from public.conversation_members c join public.memberships m on m.company_id=c.company_id and m.user_id=c.user_id
 where c.company_id=target_company and c.conversation_id=target_conversation and c.user_id=person);
$$;
CREATE FUNCTION private.can_read_message(target_company uuid,target_message uuid,person uuid DEFAULT auth.uid()) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select exists(select 1 from public.messages m where m.company_id=target_company and m.id=target_message
 and private.is_conversation_member(m.company_id,m.conversation_id,person)
 and (m.visibility='all' or m.recipient_id=person or m.author_id=person)
 and not exists(select 1 from public.message_sources s where s.company_id=m.company_id and s.message_id=m.id
   and not private.can_read_document_as(s.company_id,s.document_id,array[person])));
$$;
REVOKE ALL ON FUNCTION private.is_conversation_member(uuid,uuid,uuid),private.can_read_message(uuid,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.is_conversation_member(uuid,uuid,uuid),private.can_read_message(uuid,uuid,uuid) TO authenticated;
CREATE POLICY conversations_read ON public.conversations FOR SELECT TO authenticated USING(private.is_conversation_member(company_id,id));
CREATE POLICY conversation_members_read ON public.conversation_members FOR SELECT TO authenticated USING(private.is_conversation_member(company_id,conversation_id));
CREATE POLICY conversation_agents_read ON public.conversation_agents FOR SELECT TO authenticated USING(private.is_conversation_member(company_id,conversation_id));
CREATE POLICY messages_read ON public.messages FOR SELECT TO authenticated USING(private.can_read_message(company_id,id));
CREATE POLICY message_sources_read ON public.message_sources FOR SELECT TO authenticated USING(private.can_read_message(company_id,message_id));

-- Protezione delle scritture anche contro futuri privilegi concessi per errore.
CREATE FUNCTION private.guard_message() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 -- Le chiavi esterne possono azzerare soltanto riferimenti a profili già eliminati.
 -- Testo, fotografia del nome, pubblico e ogni altro campo restano invariati.
 if (new.author_id is distinct from old.author_id or new.recipient_id is distinct from old.recipient_id)
  and (to_jsonb(new)-'author_id'-'recipient_id') is not distinct from (to_jsonb(old)-'author_id'-'recipient_id')
  and (new.author_id is not distinct from old.author_id or (new.author_id is null and not exists(select 1 from public.profiles where id=old.author_id)))
  and (new.recipient_id is not distinct from old.recipient_id or (new.recipient_id is null and not exists(select 1 from public.profiles where id=old.recipient_id))) then
  return new;
 end if;
 if tg_op='UPDATE' and (new.deleted_at is null or old.deleted_at is not null or new.body is not null or
   (to_jsonb(new)-'deleted_at'-'body') IS DISTINCT FROM (to_jsonb(old)-'deleted_at'-'body')) then
   raise exception 'Messages are immutable' using errcode='KC003';
 end if;
 return new;
end;
$$;
CREATE TRIGGER guard_message BEFORE UPDATE ON public.messages FOR EACH ROW EXECUTE FUNCTION private.guard_message();
REVOKE ALL ON FUNCTION private.guard_message() FROM PUBLIC,anon,authenticated,service_role;
