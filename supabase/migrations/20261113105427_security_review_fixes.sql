-- Correzioni dopo la rilettura di sicurezza del passo 0.1.

-- 1. Solo un titolare concede il ruolo di titolare; un capo di reparto non torna membro semplice.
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
    raise exception 'A department head needs a leading role' using errcode = 'KM001';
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

-- 2. Un invito come titolare richiede un titolare, alla creazione e all'accettazione.
DROP POLICY "invitations_insert" ON "public"."invitations";

CREATE POLICY "invitations_insert" ON "public"."invitations"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (
    (( SELECT private.company_role(invitations.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role]))
    AND (invited_by = ( SELECT auth.uid() AS uid))
    AND ((role <> 'owner'::public.company_role) OR (( SELECT private.company_role(invitations.company_id) AS company_role) = 'owner'::public.company_role))
  );

CREATE OR REPLACE FUNCTION private.accept_invitation (
  invitation_id uuid
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  invitation public.invitations;
  verified_email text;
  inviter_role public.company_role;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select lower(email) into verified_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  select * into invitation from public.invitations where id = invitation_id for update;
  if not found or invitation.email is distinct from verified_email or invitation.expires_at <= now() then
    raise exception 'Invitation is not valid' using errcode = '42501';
  end if;
  select role into inviter_role from public.memberships
    where company_id = invitation.company_id and user_id = invitation.invited_by;
  if inviter_role is null or inviter_role not in ('owner', 'admin')
    or (invitation.role = 'owner' and inviter_role <> 'owner') then
    raise exception 'Inviter no longer authorized' using errcode = '42501';
  end if;
  -- Un invito non cambia il ruolo di una persona già presente.
  insert into public.memberships(company_id, user_id, role)
    values (invitation.company_id, auth.uid(), invitation.role) on conflict (company_id, user_id) do nothing;
  delete from public.invitations where id = invitation_id;
  return invitation.company_id;
end;
$function$;

-- 3. Chi accetta un invito sceglie una password solo se è una persona nuova.
-- Auth assegna una password casuale quando verifica un invito: la colonna della password
-- non distingue chi l'ha scelta. Il segnaposto nasce con l'utente invitato e sparisce
-- quando l'app salva la prima password.
CREATE TABLE private.pending_passwords (
  user_id    uuid                     NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT pending_passwords_pkey PRIMARY KEY (user_id)
);

REVOKE ALL ON TABLE private.pending_passwords FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.mark_pending_password()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if new.invited_at is not null and new.email_confirmed_at is null then
    insert into private.pending_passwords(user_id) values (new.id) on conflict (user_id) do nothing;
  end if;
  return new;
end;
$function$;

REVOKE ALL ON FUNCTION private.mark_pending_password() FROM PUBLIC;

CREATE TRIGGER mark_pending_password
  AFTER INSERT OR UPDATE OF invited_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.mark_pending_password();

CREATE OR REPLACE FUNCTION private.needs_password()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (select 1 from private.pending_passwords where user_id = (select auth.uid()));
$function$;

CREATE OR REPLACE FUNCTION private.first_password_saved()
  RETURNS void
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  delete from private.pending_passwords where user_id = (select auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.needs_password()
  RETURNS boolean
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.needs_password();
$function$;

CREATE OR REPLACE FUNCTION public.first_password_saved()
  RETURNS void
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.first_password_saved();
$function$;

REVOKE ALL ON FUNCTION private.needs_password() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.needs_password() TO authenticated;
REVOKE ALL ON FUNCTION private.first_password_saved() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.first_password_saved() TO authenticated;
REVOKE ALL ON FUNCTION public.needs_password() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.needs_password() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.first_password_saved() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.first_password_saved() TO authenticated, service_role;

-- 7. Al più un capo per reparto, scelto fra capi reparto, amministratori e titolari.
CREATE UNIQUE INDEX department_members_one_head ON public.department_members USING btree (company_id, department_id)
  WHERE is_head;

CREATE OR REPLACE FUNCTION private.guard_department_head()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if not new.is_head then return new; end if;
  if not exists (select 1 from public.memberships where company_id = new.company_id and user_id = new.user_id
    and role in ('department_head', 'admin', 'owner')) then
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

REVOKE ALL ON FUNCTION private.guard_department_head() FROM PUBLIC;

CREATE TRIGGER guard_department_head
  BEFORE INSERT OR UPDATE ON public.department_members
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_department_head();

-- 8. anon non legge nessuna tabella.
REVOKE SELECT ON TABLE public.companies, public.profiles, public.memberships, public.departments, public.department_members, public.invitations FROM anon;

-- 9. Le date dell'invito sono decise dal database e la durata massima è 14 giorni.
REVOKE INSERT ON TABLE public.invitations FROM authenticated;
GRANT INSERT (company_id, email, role, invited_by) ON TABLE public.invitations TO authenticated;

ALTER TABLE public.invitations
  ADD CONSTRAINT invitations_lifetime_check CHECK (expires_at <= created_at + interval '14 days');

-- 10. Gli inviti seguono la vita di chi li ha creati.
ALTER TABLE public.invitations
  DROP CONSTRAINT invitations_invited_by_fkey,
  ADD CONSTRAINT invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.profiles(id) ON DELETE CASCADE;
