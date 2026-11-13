-- Residui della seconda verifica del passo 0.4a.
CREATE TABLE private.room_changes (
 company_id uuid NOT NULL REFERENCES public.companies(company_id) ON DELETE CASCADE,
 actor uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX room_changes_actor ON private.room_changes(actor,created_at);
ALTER TABLE private.room_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.room_changes FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.consume_room_change(target_company uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 perform pg_advisory_xact_lock(hashtextextended('koala.room_changes:'||auth.uid()::text,0));
 if (select count(*) from private.room_changes where actor=auth.uid() and created_at>clock_timestamp()-interval '1 minute')
   >=coalesce(nullif(current_setting('koala.room_change_limit',true),'')::integer,30) then
  raise exception 'Too many room changes' using errcode='KC007';
 end if;
 delete from private.room_changes where actor=auth.uid() and created_at<=clock_timestamp()-interval '1 minute';
 insert into private.room_changes(company_id,actor) values(target_company,auth.uid());
end;
$$;
REVOKE ALL ON FUNCTION private.consume_room_change(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.change_conversation_member(target_company uuid,target_conversation uuid,person uuid,adding boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation public.conversations;
begin
 conversation:=private.require_conversation(target_company,target_conversation);
 if conversation.kind<>'room' or adding is null then raise exception 'Room required' using errcode='KC001'; end if;
 perform private.consume_room_change(target_company);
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
CREATE OR REPLACE FUNCTION private.change_conversation_agent(target_company uuid,target_conversation uuid,target_agent uuid,adding boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare conversation public.conversations; agent_name text; affected integer;
begin
 conversation:=private.require_conversation(target_company,target_conversation);
 if conversation.kind<>'room' or adding is null then raise exception 'Room required' using errcode='KC001'; end if;
 perform private.consume_room_change(target_company);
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

-- Correzione straordinaria dei collegamenti precedenti al divieto, comprese versioni pubblicate.
ALTER TABLE public.agent_version_documents DISABLE TRIGGER guard_agent_document;
DELETE FROM public.agent_version_documents a USING public.documents d
 WHERE d.company_id=a.company_id AND d.id=a.document_id AND d.conversation_id IS NOT NULL;
ALTER TABLE public.agent_version_documents ENABLE TRIGGER guard_agent_document;

CREATE FUNCTION public.check_attachment_message_rate(target_company uuid,target_conversation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 perform private.require_conversation(target_company,target_conversation);
 perform pg_advisory_xact_lock(hashtextextended('koala.messages.person:'||auth.uid()::text,0));
 if (select count(*) from public.messages where author_id=auth.uid() and author_type='person' and created_at>clock_timestamp()-interval '1 minute')>=private.message_rate_limit() then
  raise exception 'Too many messages' using errcode='KC005';
 end if;
end;
$$;
REVOKE ALL ON FUNCTION public.check_attachment_message_rate(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.check_attachment_message_rate(uuid,uuid) TO authenticated;

-- Il server annulla solo il proprio caricamento nuovo ancora privo di messaggi.
CREATE FUNCTION public.discard_unposted_attachment(target_company uuid,target_version uuid,actor uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare v public.document_versions;
begin
 select * into v from public.document_versions where company_id=target_company and id=target_version for update;
 if not found or v.created_by is distinct from actor or v.version_number<>1 or not exists(
  select 1 from public.documents where company_id=target_company and id=v.document_id and conversation_id is not null and uploaded_by=actor)
  or exists(select 1 from public.message_sources where company_id=target_company and document_id=v.document_id) then
  raise exception 'Attachment cannot be discarded' using errcode='42501';
 end if;
 delete from public.documents where company_id=target_company and id=v.document_id;
 return v.storage_path;
end;
$$;
REVOKE ALL ON FUNCTION public.discard_unposted_attachment(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.discard_unposted_attachment(uuid,uuid,uuid) TO service_role;
