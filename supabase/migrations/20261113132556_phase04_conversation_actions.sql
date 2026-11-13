-- Ogni mutazione serializza sulla conversazione e controlla appartenenza attuale.
CREATE FUNCTION private.require_conversation(target_company uuid,target_conversation uuid) RETURNS public.conversations
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation public.conversations;
begin
 select * into conversation from public.conversations where company_id=target_company and id=target_conversation for update;
 if not found or not private.is_conversation_member(target_company,target_conversation) or conversation.status<>'active' then
  raise exception 'Conversation membership required' using errcode='42501';
 end if;
 return conversation;
end;
$$;
CREATE FUNCTION private.room_event(target_company uuid,target_conversation uuid,event_text text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 insert into public.messages(company_id,conversation_id,author_type,author_name,body) values(target_company,target_conversation,'system','Sistema',event_text);
 update public.conversations set updated_at=clock_timestamp() where company_id=target_company and id=target_conversation;
$$;
ALTER TABLE public.access_events DROP CONSTRAINT access_events_event_type_check;
ALTER TABLE public.access_events ADD CONSTRAINT access_events_event_type_check CHECK(event_type IN (
 'department_created','department_deleted','department_member_added','department_member_changed','department_member_removed',
 'department_reservation_changed','document_access_changed','document_access_removed','agent_permission_granted','agent_permission_revoked',
 'room_member_added','room_member_removed'));
CREATE FUNCTION private.audit_conversation_member() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare target public.conversation_members; person_name text; room_kind text;
begin
 if tg_op='DELETE' then target:=old; else target:=new; end if;
 select kind into room_kind from public.conversations where company_id=target.company_id and id=target.conversation_id;
 if room_kind is distinct from 'room' then return target; end if;
 person_name:=coalesce((select display_name from public.profiles where id=target.user_id),'Persona uscita');
 perform private.room_event(target.company_id,target.conversation_id,person_name || case when tg_op='INSERT' then ' è entrato nella stanza.' else ' è uscito dalla stanza.' end);
 -- Nessun titolo, identificativo della stanza o contenuto nel registro aziendale.
 perform private.record_access_event(target.company_id,case when tg_op='INSERT' then 'room_member_added' else 'room_member_removed' end,target.user_id,null,null,jsonb_build_object('person',person_name));
 return target;
end;
$$;
CREATE TRIGGER audit_conversation_member AFTER INSERT OR DELETE ON public.conversation_members FOR EACH ROW EXECUTE FUNCTION private.audit_conversation_member();

CREATE FUNCTION private.create_conversation(target_company uuid,conversation_kind text,conversation_title text,people uuid[],chosen_agent uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare result uuid;
begin
 if not private.is_member(target_company) then raise exception 'Membership required' using errcode='42501'; end if;
 if people is null or cardinality(people)>100 or exists(select 1 from unnest(people) p where p is null or not exists(select 1 from public.memberships where company_id=target_company and user_id=p)) then
  raise exception 'Invalid conversation members' using errcode='KC001';
 end if;
 if conversation_kind='personal' and cardinality(people)>0 then raise exception 'Personal chats have one member' using errcode='KC001'; end if;
 if chosen_agent is not null and (conversation_kind<>'personal' or not private.agent_is_published(target_company,chosen_agent)) then raise exception 'Published agent required' using errcode='KC002'; end if;
 insert into public.conversations(company_id,kind,title,created_by,personal_agent_id) values(target_company,conversation_kind,btrim(conversation_title),auth.uid(),chosen_agent) returning id into result;
 insert into public.conversation_members(company_id,conversation_id,user_id) select target_company,result,p from (select distinct unnest(people||array[auth.uid()]) p) members;
 if conversation_kind='room' then perform private.room_event(target_company,result,'Stanza creata.'); end if;
 return result;
end;
$$;
CREATE FUNCTION private.change_conversation_member(target_company uuid,target_conversation uuid,person uuid,adding boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation public.conversations;
begin
 conversation:=private.require_conversation(target_company,target_conversation);
 if conversation.kind<>'room' or adding is null then raise exception 'Room required' using errcode='KC001'; end if;
 if adding then
  if not exists(select 1 from public.memberships where company_id=target_company and user_id=person) then raise exception 'Company member required' using errcode='KC001'; end if;
  insert into public.conversation_members(company_id,conversation_id,user_id) values(target_company,target_conversation,person) on conflict do nothing;
 else
  if person is distinct from auth.uid() and conversation.created_by is distinct from auth.uid() and private.company_role(target_company)<>'owner' then
   raise exception 'Room removal permission required' using errcode='42501';
  end if;
  delete from public.conversation_members where company_id=target_company and conversation_id=target_conversation and user_id=person;
 end if;
end;
$$;
CREATE FUNCTION private.change_conversation_agent(target_company uuid,target_conversation uuid,target_agent uuid,adding boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation public.conversations; agent_name text; affected integer;
begin
 conversation:=private.require_conversation(target_company,target_conversation);
 if conversation.kind<>'room' or adding is null then raise exception 'Room required' using errcode='KC001'; end if;
 select name into agent_name from public.agents where company_id=target_company and id=target_agent;
 if adding then
  if not private.agent_is_published(target_company,target_agent) then raise exception 'Published agent required' using errcode='KC002'; end if;
  insert into public.conversation_agents(company_id,conversation_id,agent_id) values(target_company,target_conversation,target_agent) on conflict do nothing;
 else
  if conversation.created_by is distinct from auth.uid() and private.company_role(target_company)<>'owner' then raise exception 'Room removal permission required' using errcode='42501'; end if;
  delete from public.conversation_agents where company_id=target_company and conversation_id=target_conversation and agent_id=target_agent;
 end if;
 get diagnostics affected = row_count;
 if affected>0 then perform private.room_event(target_company,target_conversation,agent_name || case when adding then ' è stato aggiunto alla stanza.' else ' è stato tolto dalla stanza.' end); end if;
end;
$$;
CREATE FUNCTION private.choose_personal_agent(target_company uuid,target_conversation uuid,target_agent uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation public.conversations;
begin
 conversation:=private.require_conversation(target_company,target_conversation);
 if conversation.kind<>'personal' or conversation.created_by is distinct from auth.uid() then raise exception 'Personal chat required' using errcode='42501'; end if;
 if target_agent is not null and not private.agent_is_published(target_company,target_agent) then raise exception 'Published agent required' using errcode='KC002'; end if;
 update public.conversations set personal_agent_id=target_agent,updated_at=clock_timestamp() where company_id=target_company and id=target_conversation;
end;
$$;
CREATE FUNCTION private.post_message(target_company uuid,target_conversation uuid,message_body text,private_recipient uuid,reply_to uuid,called_agents uuid[],sources jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation public.conversations; result uuid; source jsonb; version public.document_versions; agent_names text[]; agent_ids uuid[];
begin
 conversation:=private.require_conversation(target_company,target_conversation);
 if private_recipient is not null and not private.is_conversation_member(target_company,target_conversation,private_recipient) then raise exception 'Recipient must be a member' using errcode='KC001'; end if;
 if reply_to is not null and not exists(select 1 from public.messages m where m.company_id=target_company and m.conversation_id=target_conversation and m.id=reply_to and private.can_read_message(target_company,m.id)) then raise exception 'Reply unavailable' using errcode='42501'; end if;
 if called_agents is null or cardinality(called_agents)>100 then raise exception 'Invalid agents' using errcode='KC002'; end if;
 agent_ids:=case when conversation.kind='personal' and conversation.personal_agent_id is not null then array[conversation.personal_agent_id] else called_agents end;
 if exists(select 1 from unnest(agent_ids) a where a is null or not private.agent_is_published(target_company,a) or
  (conversation.kind='room' and not exists(select 1 from public.conversation_agents where company_id=target_company and conversation_id=target_conversation and agent_id=a)) or
  (conversation.kind='personal' and a is distinct from conversation.personal_agent_id)) then raise exception 'Agent unavailable' using errcode='KC002'; end if;
 select coalesce(array_agg(name order by id),'{}'),coalesce(array_agg(id order by id),'{}') into agent_names,agent_ids from public.agents where company_id=target_company and id=any(agent_ids);
 if sources is null or jsonb_typeof(sources)<>'array' or jsonb_array_length(sources)>20 then raise exception 'Invalid sources' using errcode='KC004'; end if;
 insert into public.messages(company_id,conversation_id,author_type,author_id,author_name,body,visibility,recipient_id,reply_to_id,called_agent_ids,called_agent_names)
 values(target_company,target_conversation,'person',auth.uid(),(select display_name from public.profiles where id=auth.uid()),btrim(message_body),case when private_recipient is null then 'all' else 'private' end,private_recipient,reply_to,agent_ids,agent_names) returning id into result;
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
CREATE FUNCTION private.delete_message(target_company uuid,target_message uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation_id uuid;
begin
 select m.conversation_id into conversation_id from public.messages m where m.company_id=target_company and m.id=target_message;
 perform private.require_conversation(target_company,conversation_id);
 if not exists(select 1 from public.messages where company_id=target_company and id=target_message and author_id=auth.uid() and author_type='person') then raise exception 'Author required' using errcode='42501'; end if;
 update public.messages set body=null,deleted_at=clock_timestamp() where company_id=target_company and id=target_message and deleted_at is null;
end;
$$;
CREATE FUNCTION private.published_agents(target_company uuid) RETURNS TABLE(id uuid,name text,role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select a.id,a.name,a.role from public.agents a where a.company_id=target_company and private.is_member(target_company) and private.agent_is_published(target_company,a.id) order by a.name;
$$;
REVOKE ALL ON FUNCTION private.require_conversation(uuid,uuid),private.room_event(uuid,uuid,text),private.audit_conversation_member() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.create_conversation(target_company uuid,conversation_kind text,conversation_title text,people uuid[],chosen_agent uuid) RETURNS uuid LANGUAGE sql SET search_path='' AS $$ select private.create_conversation(target_company,conversation_kind,conversation_title,people,chosen_agent); $$;
REVOKE ALL ON FUNCTION private.create_conversation(uuid,text,text,uuid[],uuid),public.create_conversation(uuid,text,text,uuid[],uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.create_conversation(uuid,text,text,uuid[],uuid),public.create_conversation(uuid,text,text,uuid[],uuid) TO authenticated;

CREATE FUNCTION public.change_conversation_member(target_company uuid,target_conversation uuid,person uuid,adding boolean) RETURNS void LANGUAGE sql SET search_path='' AS $$ select private.change_conversation_member(target_company,target_conversation,person,adding); $$;
REVOKE ALL ON FUNCTION private.change_conversation_member(uuid,uuid,uuid,boolean),public.change_conversation_member(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.change_conversation_member(uuid,uuid,uuid,boolean),public.change_conversation_member(uuid,uuid,uuid,boolean) TO authenticated;

CREATE FUNCTION public.change_conversation_agent(target_company uuid,target_conversation uuid,target_agent uuid,adding boolean) RETURNS void LANGUAGE sql SET search_path='' AS $$ select private.change_conversation_agent(target_company,target_conversation,target_agent,adding); $$;
REVOKE ALL ON FUNCTION private.change_conversation_agent(uuid,uuid,uuid,boolean),public.change_conversation_agent(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.change_conversation_agent(uuid,uuid,uuid,boolean),public.change_conversation_agent(uuid,uuid,uuid,boolean) TO authenticated;

CREATE FUNCTION public.choose_personal_agent(target_company uuid,target_conversation uuid,target_agent uuid) RETURNS void LANGUAGE sql SET search_path='' AS $$ select private.choose_personal_agent(target_company,target_conversation,target_agent); $$;
REVOKE ALL ON FUNCTION private.choose_personal_agent(uuid,uuid,uuid),public.choose_personal_agent(uuid,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.choose_personal_agent(uuid,uuid,uuid),public.choose_personal_agent(uuid,uuid,uuid) TO authenticated;

CREATE FUNCTION public.post_message(target_company uuid,target_conversation uuid,message_body text,private_recipient uuid,reply_to uuid,called_agents uuid[],sources jsonb) RETURNS uuid LANGUAGE sql SET search_path='' AS $$ select private.post_message(target_company,target_conversation,message_body,private_recipient,reply_to,called_agents,sources); $$;
REVOKE ALL ON FUNCTION private.post_message(uuid,uuid,text,uuid,uuid,uuid[],jsonb),public.post_message(uuid,uuid,text,uuid,uuid,uuid[],jsonb) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.post_message(uuid,uuid,text,uuid,uuid,uuid[],jsonb),public.post_message(uuid,uuid,text,uuid,uuid,uuid[],jsonb) TO authenticated;

CREATE FUNCTION public.delete_message(target_company uuid,target_message uuid) RETURNS void LANGUAGE sql SET search_path='' AS $$ select private.delete_message(target_company,target_message); $$;
REVOKE ALL ON FUNCTION private.delete_message(uuid,uuid),public.delete_message(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.delete_message(uuid,uuid),public.delete_message(uuid,uuid) TO authenticated;

CREATE FUNCTION public.published_agents(target_company uuid) RETURNS TABLE(id uuid,name text,role text) LANGUAGE sql SET search_path='' AS $$ select * from private.published_agents(target_company); $$;
REVOKE ALL ON FUNCTION private.published_agents(uuid),public.published_agents(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.published_agents(uuid),public.published_agents(uuid) TO authenticated;
