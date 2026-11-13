-- Rilettura di sicurezza del passo 0.3: i diritti di chi ha caricato valgono solo se
-- l'appartenenza attuale all'azienda è iniziata prima del caricamento. Dopo un'uscita e
-- un rientro, i vecchi caricamenti non danno diritti speciali. Il titolare continua a gestirli.
CREATE FUNCTION private.is_current_uploader(target_company uuid, target_document uuid, person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select person is not null and exists(select 1 from public.documents d
    join public.memberships m on m.company_id=d.company_id and m.user_id=d.uploaded_by
    where d.company_id=target_company and d.id=target_document and d.uploaded_by=person and m.created_at<=d.created_at);
$$;
REVOKE ALL ON FUNCTION private.is_current_uploader(uuid,uuid,uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION private.is_current_uploader(uuid,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.can_read_document(target_company uuid, target_document uuid, audience uuid[] DEFAULT ARRAY[auth.uid()]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select private.is_member(target_company) and coalesce(cardinality(audience)>0,false)
    and exists(select 1 from public.documents where company_id=target_company and id=target_document)
    and not exists(select 1 from unnest(audience) person where person is null or
      not exists(select 1 from public.memberships m where m.company_id=target_company and m.user_id=person) or
      not (private.is_current_uploader(target_company,target_document,person)
        or exists(select 1 from public.document_access a where a.company_id=target_company and a.document_id=target_document
          and (a.kind='company' or a.user_id=person or exists(select 1 from public.department_members dm
            where dm.company_id=target_company and dm.department_id=a.department_id and dm.user_id=person)))));
$$;
CREATE OR REPLACE FUNCTION private.can_edit_document(target_company uuid, target_document uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select private.is_member(target_company) and exists(select 1 from public.documents where company_id=target_company and id=target_document)
    and (private.is_current_uploader(target_company,target_document,auth.uid()) or private.company_role(target_company)='owner');
$$;
