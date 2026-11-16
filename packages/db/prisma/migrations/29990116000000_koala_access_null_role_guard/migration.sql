-- Koala fork: an absent company role must not evade the bot-content trigger through SQL NULL.
BEGIN;
CREATE OR REPLACE FUNCTION koala_access_guard_bot_update() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT public.app_rls_bypass()
    AND COALESCE(public.koala_company_role(OLD."spaceId"),'') NOT IN ('owner','companyAdmin')
    AND to_jsonb(NEW)-'updatedAt' IS DISTINCT FROM to_jsonb(OLD)-'updatedAt' THEN
    RAISE EXCEPTION 'Only the owner and company administrators can manage agents' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
COMMIT;
