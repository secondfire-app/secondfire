-- Correzioni della rilettura di sicurezza del passo 0.4a: risposte, cancellazione, limiti e nomi.

-- Limiti configurabili con le impostazioni del database (ALTER DATABASE ... SET koala.*).
CREATE FUNCTION private.message_rate_limit() RETURNS integer
LANGUAGE sql STABLE SET search_path='' AS $$ select coalesce(nullif(current_setting('koala.message_rate_limit',true),'')::integer,30); $$;
CREATE FUNCTION private.room_rate_limit() RETURNS integer
LANGUAGE sql STABLE SET search_path='' AS $$ select coalesce(nullif(current_setting('koala.room_rate_limit',true),'')::integer,10); $$;
REVOKE ALL ON FUNCTION private.message_rate_limit(),private.room_rate_limit() FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX messages_author_recent ON public.messages(author_id,created_at) WHERE author_type='person';
CREATE INDEX conversations_creator_recent ON public.conversations(created_by,created_at) WHERE kind='room';

-- «Sistema» identifica soltanto gli eventi della stanza.
ALTER TABLE public.profiles ADD CONSTRAINT profiles_display_name_reserved CHECK(lower(btrim(display_name))<>'sistema');

-- Il riferimento alla risposta non è più una colonna leggibile: ogni lettore lo ottiene
-- soltanto se può leggere anche il messaggio originale, altrimenti è nullo.
CREATE TABLE private.message_replies(
 company_id uuid NOT NULL, conversation_id uuid NOT NULL, message_id uuid NOT NULL, reply_to_id uuid NOT NULL,
 PRIMARY KEY(company_id,message_id),
 FOREIGN KEY(company_id,conversation_id,message_id) REFERENCES public.messages(company_id,conversation_id,id) ON DELETE CASCADE,
 FOREIGN KEY(company_id,conversation_id,reply_to_id) REFERENCES public.messages(company_id,conversation_id,id) ON DELETE CASCADE
);
ALTER TABLE private.message_replies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.message_replies FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO private.message_replies(company_id,conversation_id,message_id,reply_to_id)
 SELECT company_id,conversation_id,id,reply_to_id FROM public.messages WHERE reply_to_id IS NOT NULL;
ALTER TABLE public.messages DROP COLUMN reply_to_id;
CREATE FUNCTION private.message_reply_to(target_company uuid,target_message uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select r.reply_to_id from private.message_replies r where r.company_id=target_company and r.message_id=target_message
  and private.can_read_message(r.company_id,r.message_id,auth.uid()) and private.can_read_message(r.company_id,r.reply_to_id,auth.uid());
$$;
-- Campo calcolato per l'API: select=id,reply_to_id.
CREATE FUNCTION public.reply_to_id(m public.messages) RETURNS uuid
LANGUAGE sql STABLE SET search_path='' AS $$ select private.message_reply_to(m.company_id,m.id); $$;
REVOKE ALL ON FUNCTION private.message_reply_to(uuid,uuid),public.reply_to_id(public.messages) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.message_reply_to(uuid,uuid),public.reply_to_id(public.messages) TO authenticated;

CREATE OR REPLACE FUNCTION private.create_conversation(target_company uuid,conversation_kind text,conversation_title text,people uuid[],chosen_agent uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare result uuid;
begin
 if not private.is_member(target_company) then raise exception 'Membership required' using errcode='42501'; end if;
 if people is null or cardinality(people)>100 or exists(select 1 from unnest(people) p where p is null or not exists(select 1 from public.memberships where company_id=target_company and user_id=p)) then
  raise exception 'Invalid conversation members' using errcode='KC001';
 end if;
 if conversation_kind='personal' and cardinality(people)>0 then raise exception 'Personal chats have one member' using errcode='KC001'; end if;
 if chosen_agent is not null and (conversation_kind<>'personal' or not private.agent_is_published(target_company,chosen_agent)) then raise exception 'Published agent required' using errcode='KC002'; end if;
 if conversation_kind='room' then
  perform pg_advisory_xact_lock(hashtextextended('koala.rooms.person:'||auth.uid()::text,0));
  if (select count(*) from public.conversations where created_by=auth.uid() and kind='room' and created_at>clock_timestamp()-interval '1 hour')>=private.room_rate_limit() then
   raise exception 'Too many new rooms' using errcode='KC006';
  end if;
 end if;
 insert into public.conversations(company_id,kind,title,created_by,personal_agent_id,created_at) values(target_company,conversation_kind,btrim(conversation_title),auth.uid(),chosen_agent,clock_timestamp()) returning id into result;
 insert into public.conversation_members(company_id,conversation_id,user_id) select target_company,result,p from (select distinct unnest(people||array[auth.uid()]) p) members;
 if conversation_kind='room' then perform private.room_event(target_company,result,'Stanza creata.'); end if;
 return result;
end;
$$;

-- Risposta a un messaggio privato: resta privata fra le stesse due persone.
CREATE FUNCTION private.reply_recipient(target_company uuid,target_conversation uuid,reply_to uuid,requested uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
declare original public.messages; other uuid;
begin
 if reply_to is null then return requested; end if;
 select * into original from public.messages m where m.company_id=target_company and m.conversation_id=target_conversation and m.id=reply_to
  and private.can_read_message(target_company,m.id,auth.uid());
 if not found then raise exception 'Reply unavailable' using errcode='42501'; end if;
 if original.visibility<>'private' then return requested; end if;
 if auth.uid() is distinct from original.author_id and auth.uid() is distinct from original.recipient_id then raise exception 'Reply unavailable' using errcode='42501'; end if;
 other:=case when auth.uid()=original.author_id then original.recipient_id else original.author_id end;
 if other is null then raise exception 'Reply unavailable' using errcode='42501'; end if;
 return other;
end;
$$;
REVOKE ALL ON FUNCTION private.reply_recipient(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.post_message(target_company uuid,target_conversation uuid,message_body text,private_recipient uuid,reply_to uuid,called_agents uuid[],sources jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation public.conversations; result uuid; source jsonb; version public.document_versions; agent_names text[]; agent_ids uuid[]; recipient uuid;
begin
 conversation:=private.require_conversation(target_company,target_conversation);
 perform pg_advisory_xact_lock(hashtextextended('koala.messages.person:'||auth.uid()::text,0));
 if (select count(*) from public.messages where author_id=auth.uid() and author_type='person' and created_at>clock_timestamp()-interval '1 minute')>=private.message_rate_limit() then
  raise exception 'Too many messages' using errcode='KC005';
 end if;
 recipient:=private.reply_recipient(target_company,target_conversation,reply_to,private_recipient);
 if recipient is not null and not private.is_conversation_member(target_company,target_conversation,recipient) then raise exception 'Recipient must be a member' using errcode='KC001'; end if;
 if called_agents is null or cardinality(called_agents)>100 then raise exception 'Invalid agents' using errcode='KC002'; end if;
 agent_ids:=case when conversation.kind='personal' and conversation.personal_agent_id is not null then array[conversation.personal_agent_id] else called_agents end;
 if exists(select 1 from unnest(agent_ids) a where a is null or not private.agent_is_published(target_company,a) or
  (conversation.kind='room' and not exists(select 1 from public.conversation_agents where company_id=target_company and conversation_id=target_conversation and agent_id=a)) or
  (conversation.kind='personal' and a is distinct from conversation.personal_agent_id)) then raise exception 'Agent unavailable' using errcode='KC002'; end if;
 select coalesce(array_agg(name order by id),'{}'),coalesce(array_agg(id order by id),'{}') into agent_names,agent_ids from public.agents where company_id=target_company and id=any(agent_ids);
 if sources is null or jsonb_typeof(sources)<>'array' or jsonb_array_length(sources)>20 then raise exception 'Invalid sources' using errcode='KC004'; end if;
 insert into public.messages(company_id,conversation_id,author_type,author_id,author_name,body,visibility,recipient_id,called_agent_ids,called_agent_names)
 values(target_company,target_conversation,'person',auth.uid(),(select display_name from public.profiles where id=auth.uid()),btrim(message_body),case when recipient is null then 'all' else 'private' end,recipient,agent_ids,agent_names) returning id into result;
 if reply_to is not null then
  insert into private.message_replies(company_id,conversation_id,message_id,reply_to_id) values(target_company,target_conversation,result,reply_to);
 end if;
 for source in select value from jsonb_array_elements(sources) loop
  if jsonb_typeof(source)<>'object' or exists(select 1 from jsonb_object_keys(source) k where k not in ('version_id','chunk_id')) then raise exception 'Invalid source' using errcode='KC004'; end if;
  select * into version from public.document_versions where company_id=target_company and id=(source->>'version_id')::uuid;
  if not found or not private.can_read_document(target_company,version.document_id) then raise exception 'Source unavailable' using errcode='42501'; end if;
  insert into public.message_sources(company_id,message_id,document_id,version_id,chunk_id) values(target_company,result,version.document_id,version.id,(source->>'chunk_id')::uuid);
 end loop;
 -- Una risposta a un messaggio eredita anche le sue fonti: nessun aggiramento citandone il testo.
 if reply_to is not null then
  insert into public.message_sources(company_id,message_id,document_id,version_id,chunk_id)
   select company_id,result,document_id,version_id,chunk_id from public.message_sources where company_id=target_company and message_id=reply_to on conflict do nothing;
 end if;
 return result;
end;
$$;

-- Filtro sull'autore fin dall'inizio; stesso rifiuto per inesistente, non membro e non autore.
CREATE OR REPLACE FUNCTION private.delete_message(target_company uuid,target_message uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare target_conversation uuid;
begin
 select m.conversation_id into target_conversation from public.messages m
  where m.company_id=target_company and m.id=target_message and m.author_id=auth.uid() and m.author_type='person';
 if not found then perform private.deny_conversation(); end if;
 perform private.require_conversation(target_company,target_conversation);
 update public.messages set body=null,deleted_at=clock_timestamp()
  where company_id=target_company and id=target_message and author_id=auth.uid() and author_type='person' and deleted_at is null;
end;
$$;
