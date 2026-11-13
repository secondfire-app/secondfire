-- La password iniziale richiede un invito accettato (almeno una appartenenza).
-- Auth genera una password casuale durante la conferma: quella transizione non è
-- la scelta della persona e non deve cancellare il segnaposto.
CREATE FUNCTION private.guard_first_password() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  if old.email_confirmed_at is not null and new.encrypted_password is distinct from old.encrypted_password
    and exists (select 1 from private.pending_passwords where user_id = new.id) then
    if not exists (select 1 from public.memberships where user_id = new.id) then
      raise exception 'Accept an invitation before choosing a password' using errcode = '42501';
    end if;
    delete from private.pending_passwords where user_id = new.id;
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.guard_first_password() FROM PUBLIC;
CREATE TRIGGER guard_first_password BEFORE UPDATE OF encrypted_password ON auth.users
FOR EACH ROW EXECUTE FUNCTION private.guard_first_password();
-- Nessuna chiamata separata può dichiarare una password salvata: il trigger è atomico.
DROP FUNCTION public.first_password_saved();
DROP FUNCTION private.first_password_saved();

-- Revocare l'ultimo invito elimina soltanto l'utente invitato mai confermato,
-- privo di appartenenze e di altri inviti in attesa. L'accettazione conserva l'utente.
CREATE FUNCTION private.clean_revoked_invitee() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
declare invitee uuid;
begin
  select id into invitee from auth.users
    where lower(email) = lower(old.email) and invited_at is not null and email_confirmed_at is null for update;
  if invitee is not null
    and not exists (select 1 from public.memberships where user_id = invitee)
    and not exists (select 1 from public.invitations where lower(email) = lower(old.email) and expires_at > now()) then
    delete from auth.users where id = invitee;
  end if;
  return old;
end;
$$;
REVOKE ALL ON FUNCTION private.clean_revoked_invitee() FROM PUBLIC;
CREATE TRIGGER clean_revoked_invitee AFTER DELETE ON public.invitations
FOR EACH ROW EXECUTE FUNCTION private.clean_revoked_invitee();

CREATE OR REPLACE FUNCTION private.guard_membership()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if tg_op = 'UPDATE' and (new.company_id <> old.company_id or new.user_id <> old.user_id) then
    raise exception 'Membership identity is immutable' using errcode = '42501';
  end if;
  -- Il blocco sulla riga azienda serializza anche rimozioni concorrenti di titolari.
  perform 1 from public.companies where company_id = old.company_id for update;
  if not found then return old; end if;
  if tg_op = 'UPDATE' and new.role = 'owner' and old.role <> 'owner' and auth.uid() is not null
    and private.company_role(old.company_id) is distinct from 'owner'::public.company_role then
    raise exception 'Only an owner can grant the owner role' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.role = 'member' and old.role <> 'member' and exists (
    select 1 from public.department_members
    where company_id = old.company_id and user_id = old.user_id and is_head) then
    raise exception 'Remove the department head assignment first' using errcode = 'KM003';
  end if;
  if old.role = 'owner' then
    if private.company_role(old.company_id) = 'admin' then
      raise exception 'An admin cannot change an owner' using errcode = '42501';
    end if;
    if tg_op = 'DELETE' or new.role <> 'owner' then
      if (select count(*) from public.memberships where company_id = old.company_id and role = 'owner') <= 1 then
        raise exception 'The company must retain an owner';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.guard_department_head()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if not new.is_head then return new; end if;
  if not exists (select 1 from public.memberships where company_id = new.company_id and user_id = new.user_id
    and role in ('department_head', 'admin', 'owner') for update) then
    raise exception 'A department head needs a leading role' using errcode = 'KM001';
  end if;
  -- Messaggio chiaro prima dell'indice unico, che resta la garanzia contro le corse.
  if exists (select 1 from public.department_members where company_id = new.company_id
    and department_id = new.department_id and is_head and user_id <> new.user_id) then
    raise exception 'The department already has a head' using errcode = 'KM002';
  end if;
  return new;
end;
$function$;

