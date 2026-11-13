SET local check_function_bodies = off;

CREATE SCHEMA "private";

CREATE TABLE "public"."companies" (
  "company_id" uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "name"       text                     NOT NULL,
  "is_koala"   boolean                  NOT NULL DEFAULT false,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "companies_name_check" CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 100))),
  CONSTRAINT "companies_pkey" PRIMARY KEY (company_id)
);

ALTER TABLE "public"."companies"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."department_members" (
  "company_id"    uuid    NOT NULL,
  "department_id" uuid    NOT NULL,
  "user_id"       uuid    NOT NULL,
  "is_head"       boolean NOT NULL DEFAULT false,
  CONSTRAINT "department_members_pkey" PRIMARY KEY (company_id, department_id, user_id)
);

ALTER TABLE "public"."department_members"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."departments" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "company_id" uuid                     NOT NULL,
  "name"       text                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "departments_company_id_id_key" UNIQUE (company_id, id),
  CONSTRAINT "departments_company_id_name_key" UNIQUE (company_id, name),
  CONSTRAINT "departments_name_check" CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 100))),
  CONSTRAINT "departments_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."departments"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."invitations" (
  "id"         uuid NOT NULL DEFAULT gen_random_uuid(),
  "company_id" uuid NOT NULL,
  "email"      text NOT NULL,
  CONSTRAINT "invitations_company_id_email_key" UNIQUE (company_id, email),
  CONSTRAINT "invitations_email_check" CHECK (((email = lower(btrim(email))) AND (length(email) <= 254) AND (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'::text))),
  CONSTRAINT "invitations_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."invitations"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."memberships" (
  "company_id" uuid NOT NULL,
  "user_id"    uuid NOT NULL,
  CONSTRAINT "memberships_pkey" PRIMARY KEY (company_id, user_id)
);

ALTER TABLE "public"."memberships"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."profiles" (
  "id"           uuid                     NOT NULL,
  "email"        text                     NOT NULL,
  "display_name" text                     NOT NULL,
  "created_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "profiles_display_name_check" CHECK (((length(display_name) >= 1) AND (length(display_name) <= 254))),
  CONSTRAINT "profiles_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."profiles"
  ENABLE ROW LEVEL SECURITY;

CREATE TYPE "public"."company_role" AS ENUM (
  'owner',
  'admin',
  'department_head',
  'member'
);

ALTER TABLE "public"."invitations"
  ADD COLUMN "role" public.company_role NOT NULL DEFAULT 'member'::public.company_role;

ALTER TABLE "public"."invitations"
  ADD COLUMN "invited_by" uuid NOT NULL;

ALTER TABLE "public"."invitations"
  ADD COLUMN "expires_at" timestamp WITH time zone NOT NULL DEFAULT (now() + '7 days'::interval);

ALTER TABLE "public"."invitations"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

ALTER TABLE "public"."memberships"
  ADD COLUMN "role" public.company_role NOT NULL DEFAULT 'member'::public.company_role;

ALTER TABLE "public"."memberships"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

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
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select lower(email) into verified_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  select * into invitation from public.invitations where id = invitation_id for update;
  if not found or invitation.email is distinct from verified_email or invitation.expires_at <= now() then
    raise exception 'Invitation is not valid' using errcode = '42501';
  end if;
  if not exists (select 1 from public.memberships where company_id = invitation.company_id
    and user_id = invitation.invited_by and role in ('owner','admin')) then
    raise exception 'Inviter no longer authorized' using errcode = '42501';
  end if;
  -- Un invito non cambia il ruolo di una persona già presente.
  insert into public.memberships(company_id, user_id, role)
    values (invitation.company_id, auth.uid(), invitation.role) on conflict (company_id, user_id) do nothing;
  delete from public.invitations where id = invitation_id;
  return invitation.company_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.company_role (
  target_company uuid
)
  RETURNS public.company_role
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select role from public.memberships where company_id = target_company and user_id = (select auth.uid());
$function$;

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

CREATE OR REPLACE FUNCTION private.is_member (
  target_company uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (select 1 from public.memberships where company_id = target_company and user_id = (select auth.uid()));
$function$;

CREATE OR REPLACE FUNCTION private.require_owner()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  if exists (select 1 from public.companies where company_id = new.company_id)
    and not exists (select 1 from public.memberships where company_id = new.company_id and role = 'owner') then
    raise exception 'The company must have an owner';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.shares_company (
  target_user uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
  select exists (select 1 from public.memberships mine join public.memberships theirs using (company_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = target_user);
$function$;

CREATE OR REPLACE FUNCTION private.sync_profile()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  insert into public.profiles(id, email, display_name) values (new.id, lower(new.email), lower(new.email))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.accept_invitation (
  invitation_id uuid
)
  RETURNS uuid
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  select private.accept_invitation(invitation_id);
$function$;

REVOKE ALL ON FUNCTION "public"."accept_invitation"(uuid) FROM PUBLIC, "anon";

ALTER TABLE "public"."department_members"
  ADD CONSTRAINT "department_members_company_id_fkey" FOREIGN KEY (company_id) REFERENCES public.companies(company_id) ON DELETE CASCADE;

ALTER TABLE "public"."departments"
  ADD CONSTRAINT "departments_company_id_fkey" FOREIGN KEY (company_id) REFERENCES public.companies(company_id) ON DELETE CASCADE;

ALTER TABLE "public"."department_members"
  ADD CONSTRAINT "department_members_company_id_department_id_fkey" FOREIGN KEY (company_id, department_id) REFERENCES public.departments(company_id, id) ON DELETE RESTRICT;

ALTER TABLE "public"."invitations"
  ADD CONSTRAINT "invitations_company_id_fkey" FOREIGN KEY (company_id) REFERENCES public.companies(company_id) ON DELETE CASCADE;

ALTER TABLE "public"."memberships"
  ADD CONSTRAINT "memberships_company_id_fkey" FOREIGN KEY (company_id) REFERENCES public.companies(company_id) ON DELETE CASCADE;

ALTER TABLE "public"."department_members"
  ADD CONSTRAINT "department_members_company_id_user_id_fkey" FOREIGN KEY (company_id, user_id) REFERENCES public.memberships(company_id, user_id) ON DELETE CASCADE;

ALTER TABLE "public"."profiles"
  ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."invitations"
  ADD CONSTRAINT "invitations_invited_by_fkey" FOREIGN KEY (invited_by) REFERENCES public.profiles(id);

ALTER TABLE "public"."memberships"
  ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX companies_one_koala ON public.companies USING btree (is_koala)
  WHERE is_koala;

CREATE INDEX department_members_user ON public.department_members USING btree (company_id, user_id);

CREATE INDEX invitations_invited_by ON public.invitations USING btree (invited_by);

CREATE INDEX memberships_user_company ON public.memberships USING btree (user_id, company_id);

CREATE TRIGGER sync_profile
  AFTER INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_profile();

CREATE CONSTRAINT TRIGGER company_requires_owner
  AFTER INSERT ON public.companies DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION private.require_owner();

CREATE TRIGGER guard_membership
  BEFORE DELETE OR UPDATE ON public.memberships
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_membership();

CREATE POLICY "companies_read" ON "public"."companies"
  FOR SELECT
  TO "authenticated"
  USING (( SELECT private.is_member(companies.company_id) AS is_member));

CREATE POLICY "department_members_delete" ON "public"."department_members"
  FOR DELETE
  TO "authenticated"
  USING ((( SELECT private.company_role(department_members.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "department_members_insert" ON "public"."department_members"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT private.company_role(department_members.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "department_members_read" ON "public"."department_members"
  FOR SELECT
  TO "authenticated"
  USING (( SELECT private.is_member(department_members.company_id) AS is_member));

CREATE POLICY "department_members_update" ON "public"."department_members"
  FOR UPDATE
  TO "authenticated"
  USING ((( SELECT private.company_role(department_members.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])))
  WITH CHECK ((( SELECT private.company_role(department_members.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "departments_delete" ON "public"."departments"
  FOR DELETE
  TO "authenticated"
  USING ((( SELECT private.company_role(departments.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "departments_insert" ON "public"."departments"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT private.company_role(departments.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "departments_read" ON "public"."departments"
  FOR SELECT
  TO "authenticated"
  USING (( SELECT private.is_member(departments.company_id) AS is_member));

CREATE POLICY "departments_update" ON "public"."departments"
  FOR UPDATE
  TO "authenticated"
  USING ((( SELECT private.company_role(departments.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])))
  WITH CHECK ((( SELECT private.company_role(departments.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "invitations_delete" ON "public"."invitations"
  FOR DELETE
  TO "authenticated"
  USING ((( SELECT private.company_role(invitations.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "invitations_insert" ON "public"."invitations"
  FOR INSERT
  TO "authenticated"
  WITH
    CHECK
    (((( SELECT private.company_role(invitations.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])) AND (invited_by = ( SELECT
    auth.uid() AS uid))));

CREATE POLICY "invitations_read" ON "public"."invitations"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT private.company_role(invitations.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "memberships_delete" ON "public"."memberships"
  FOR DELETE
  TO "authenticated"
  USING ((( SELECT private.company_role(memberships.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "memberships_read" ON "public"."memberships"
  FOR SELECT
  TO "authenticated"
  USING (( SELECT private.is_member(memberships.company_id) AS is_member));

CREATE POLICY "memberships_update" ON "public"."memberships"
  FOR UPDATE
  TO "authenticated"
  USING ((( SELECT private.company_role(memberships.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])))
  WITH CHECK ((( SELECT private.company_role(memberships.company_id) AS company_role) = ANY (ARRAY['owner'::public.company_role, 'admin'::public.company_role])));

CREATE POLICY "profiles_read" ON "public"."profiles"
  FOR SELECT
  TO "authenticated"
  USING (((id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.shares_company(profiles.id) AS shares_company)));

COMMENT ON TABLE "public"."profiles" IS 'Identità globale: company_id non applicabile perché memberships è molti a molti. RLS limita la lettura a sé e ai colleghi.';

REVOKE ALL ON FUNCTION "private"."accept_invitation"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."accept_invitation"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "private"."company_role"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."company_role"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "private"."guard_membership"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "private"."is_member"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."is_member"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "private"."require_owner"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "private"."shares_company"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."shares_company"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "private"."sync_profile"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."accept_invitation"(uuid) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."accept_invitation"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."accept_invitation"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."accept_invitation"(uuid) TO "service_role";

GRANT USAGE ON SCHEMA "private" TO "authenticated", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."companies" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."companies" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."companies" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."companies" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."department_members" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."department_members" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."department_members" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."department_members" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."departments" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."departments" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."departments" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."departments" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."invitations" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."invitations" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."invitations" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."invitations" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."memberships" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."memberships" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."memberships" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."memberships" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."profiles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."profiles" TO "service_role";

