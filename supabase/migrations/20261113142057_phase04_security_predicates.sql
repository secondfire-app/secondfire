-- Correzioni della rilettura di sicurezza del passo 0.4a: predicati, rifiuti e anteprima d'ingresso.

-- Un solo rifiuto per conversazione inesistente, non membro, non autore o anteprima non ammessa.
CREATE FUNCTION private.deny_conversation() RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
begin
 raise exception 'Conversation unavailable' using errcode='42501';
end;
$$;
REVOKE ALL ON FUNCTION private.deny_conversation() FROM PUBLIC,anon,authenticated,service_role;

-- Varianti legate alla sessione per le regole di accesso. Le varianti con una persona
-- arbitraria restano interne alle funzioni del database.
CREATE FUNCTION private.is_my_conversation(target_company uuid,target_conversation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select private.is_conversation_member(target_company,target_conversation,auth.uid());
$$;
CREATE FUNCTION private.can_read_my_message(target_company uuid,target_message uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select private.can_read_message(target_company,target_message,auth.uid());
$$;
REVOKE ALL ON FUNCTION private.is_my_conversation(uuid,uuid),private.can_read_my_message(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.is_my_conversation(uuid,uuid),private.can_read_my_message(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.is_conversation_member(uuid,uuid,uuid),private.can_read_message(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

DROP POLICY conversations_read ON public.conversations;
DROP POLICY conversation_members_read ON public.conversation_members;
DROP POLICY conversation_agents_read ON public.conversation_agents;
DROP POLICY messages_read ON public.messages;
DROP POLICY message_sources_read ON public.message_sources;
CREATE POLICY conversations_read ON public.conversations FOR SELECT TO authenticated USING(private.is_my_conversation(company_id,id));
CREATE POLICY conversation_members_read ON public.conversation_members FOR SELECT TO authenticated USING(private.is_my_conversation(company_id,conversation_id));
CREATE POLICY conversation_agents_read ON public.conversation_agents FOR SELECT TO authenticated USING(private.is_my_conversation(company_id,conversation_id));
CREATE POLICY messages_read ON public.messages FOR SELECT TO authenticated USING(private.can_read_my_message(company_id,id));
CREATE POLICY message_sources_read ON public.message_sources FOR SELECT TO authenticated USING(private.can_read_my_message(company_id,message_id));

-- Appartenenza prima del blocco: chi non è membro non attende e non distingue i casi.
-- Dopo il blocco l'appartenenza si ricontrolla, perché può essere cambiata nell'attesa.
CREATE OR REPLACE FUNCTION private.require_conversation(target_company uuid,target_conversation uuid) RETURNS public.conversations
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation public.conversations;
begin
 if not private.is_conversation_member(target_company,target_conversation,auth.uid()) then perform private.deny_conversation(); end if;
 select * into conversation from public.conversations where company_id=target_company and id=target_conversation for update;
 if not found or conversation.status<>'active' or not private.is_conversation_member(target_company,target_conversation,auth.uid()) then
  perform private.deny_conversation();
 end if;
 return conversation;
end;
$$;
REVOKE ALL ON FUNCTION private.require_conversation(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- L'anteprima è per chi può aggiungere persone (i membri di una stanza attiva) e riguarda
-- solo chi non è ancora membro. Conta soltanto i messaggi che chi chiede sa già leggere.
CREATE OR REPLACE FUNCTION private.preview_conversation_member(target_company uuid,target_conversation uuid,person uuid) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
declare hidden integer;
begin
 if person is null or person=auth.uid()
  or not private.is_conversation_member(target_company,target_conversation,auth.uid())
  or not exists(select 1 from public.conversations where company_id=target_company and id=target_conversation and kind='room' and status='active')
  or not exists(select 1 from public.memberships where company_id=target_company and user_id=person)
  or exists(select 1 from public.conversation_members where company_id=target_company and conversation_id=target_conversation and user_id=person) then
  perform private.deny_conversation();
 end if;
 select count(*) into hidden from public.messages m where m.company_id=target_company and m.conversation_id=target_conversation
  and private.can_read_message(target_company,m.id,auth.uid())
  and (not coalesce(m.visibility='all' or m.recipient_id=person or m.author_id=person,false)
   or exists(select 1 from public.message_sources s join public.documents d on d.company_id=s.company_id and d.id=s.document_id
     where s.company_id=m.company_id and s.message_id=m.id and d.conversation_id is distinct from target_conversation
       and not private.can_read_document_as(target_company,s.document_id,array[person])));
 return hidden;
end;
$$;
