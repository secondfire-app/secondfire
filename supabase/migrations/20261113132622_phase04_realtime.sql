-- Broadcast privato per persona e azienda. Non contiene messaggi, nomi o identificativi.
-- RLS autorizza l'iscrizione; il destinatario viene ricontrollato per ogni invio.
-- L'autorizzazione Broadcast della connessione è memorizzata: non basta un canale per stanza.
CREATE FUNCTION private.realtime_topic_allowed(channel_topic text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 select auth.uid() is not null and exists(select 1 from public.memberships where user_id=auth.uid()
   and channel_topic='koala:'||company_id::text||':'||user_id::text);
$$;
REVOKE ALL ON FUNCTION private.realtime_topic_allowed(text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.realtime_topic_allowed(text) TO authenticated;
CREATE POLICY koala_private_updates ON realtime.messages FOR SELECT TO authenticated USING (
 extension='broadcast' AND private.realtime_topic_allowed((select realtime.topic())));

CREATE FUNCTION private.notify_message_readers(target_company uuid,target_message uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare person uuid;
begin
 for person in select cm.user_id from public.conversation_members cm join public.messages m on m.company_id=cm.company_id and m.conversation_id=cm.conversation_id
  where m.company_id=target_company and m.id=target_message and private.can_read_message(target_company,target_message,cm.user_id) loop
   perform realtime.send('{"changed":true}'::jsonb,'changed','koala:'||target_company::text||':'||person::text,true);
 end loop;
end;
$$;
CREATE FUNCTION private.notify_message_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
begin
 perform private.notify_message_readers(new.company_id,new.id);
 return new;
end;
$$;
-- Il controllo avviene a fine transazione, dopo l'inserimento di tutte le fonti.
CREATE CONSTRAINT TRIGGER notify_message_change AFTER INSERT OR UPDATE ON public.messages DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION private.notify_message_change();
CREATE FUNCTION private.notify_attachment_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare person uuid; conversation uuid;
begin
 select conversation_id into conversation from public.documents where company_id=new.company_id and id=new.document_id;
 if conversation is not null then
  for person in select user_id from public.conversation_members where company_id=new.company_id and conversation_id=conversation loop
   if private.can_read_document_as(new.company_id,new.document_id,array[person]) then
    perform realtime.send('{"changed":true}'::jsonb,'changed','koala:'||new.company_id::text||':'||person::text,true);
   end if;
  end loop;
 end if;
 return new;
end;
$$;
CREATE CONSTRAINT TRIGGER notify_attachment_change AFTER INSERT OR UPDATE ON public.document_versions DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION private.notify_attachment_change();
CREATE FUNCTION private.notify_source_access_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare target public.document_access; message_id uuid;
begin
 if tg_op='DELETE' then target:=old; else target:=new; end if;
 for message_id in select s.message_id from public.message_sources s where s.company_id=target.company_id and s.document_id=target.document_id loop
  perform private.notify_message_readers(target.company_id,message_id);
 end loop;
 return target;
end;
$$;
CREATE CONSTRAINT TRIGGER notify_source_access_change AFTER INSERT OR UPDATE OR DELETE ON public.document_access DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION private.notify_source_access_change();
REVOKE ALL ON FUNCTION private.notify_message_readers(uuid,uuid),private.notify_message_change(),private.notify_attachment_change(),private.notify_source_access_change() FROM PUBLIC,anon,authenticated,service_role;
