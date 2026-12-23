BEGIN;

ALTER TABLE public.koala_pilot_erasure_receipts
  ADD COLUMN IF NOT EXISTS space_name text;

UPDATE public.koala_pilot_erasure_receipts r
SET space_name = s.name
FROM public.spaces s
WHERE r.space_id = s.id AND r.space_name IS NULL;

CREATE OR REPLACE FUNCTION koala_pilot_erase_person_in_space(
  target_space text,
  target_user text,
  target_email text DEFAULT NULL,
  always_record boolean DEFAULT false
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  org_id text;
  target_space_name text;
  fallback_owner text;
  resolved_email text;
  rows_affected integer;
  personal_count integer := 0;
  shared_count integer := 0;
BEGIN
  SELECT s."organizationId", s.name INTO org_id, target_space_name
  FROM public.spaces s
  WHERE s.id = target_space AND s."deletingAt" IS NULL;
  IF org_id IS NULL THEN
    RETURN;
  END IF;

  resolved_email := COALESCE(
    lower(target_email),
    (SELECT lower(u.email) FROM public."user" u WHERE u.id = target_user)
  );

  DELETE FROM public.member_memory_documents
  WHERE "spaceId" = target_space AND "memberUserId" = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  personal_count := personal_count + rows_affected;

  DELETE FROM public.memory_suggestions
  WHERE "spaceId" = target_space AND "proposerUserId" = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  personal_count := personal_count + rows_affected;

  DELETE FROM public.koala_pilot_memory_entries
  WHERE space_id = target_space AND exception_of IS NOT NULL AND author_id = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  personal_count := personal_count + rows_affected;

  DELETE FROM public.koala_program_keys
  WHERE space_id = target_space AND user_id = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  personal_count := personal_count + rows_affected;

  DELETE FROM public.scratchpad_items
  WHERE "spaceId" = target_space AND "memberUserId" = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  personal_count := personal_count + rows_affected;

  DELETE FROM public.koala_pilot_project_people
  WHERE user_id = target_user
    AND project_id IN (SELECT id FROM public.koala_pilot_projects WHERE space_id = target_space);
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  personal_count := personal_count + rows_affected;

  DELETE FROM public.koala_pilot_chat_people
  WHERE user_id = target_user
    AND chat_id IN (SELECT id FROM public.koala_pilot_chats WHERE space_id = target_space);
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  personal_count := personal_count + rows_affected;

  DELETE FROM public.koala_pilot_chat_invites
  WHERE chat_id IN (SELECT id FROM public.koala_pilot_chats WHERE space_id = target_space)
    AND (
      accepted_user_id = target_user
      OR (resolved_email IS NOT NULL AND email = resolved_email)
    );
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  personal_count := personal_count + rows_affected;

  UPDATE public.koala_pilot_memory_entries
  SET author_id = NULL
  WHERE space_id = target_space AND exception_of IS NULL AND author_id = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  shared_count := shared_count + rows_affected;

  UPDATE public.koala_pilot_memory_revisions
  SET editor_id = NULL
  WHERE editor_id = target_user
    AND entry_id IN (SELECT id FROM public.koala_pilot_memory_entries WHERE space_id = target_space);
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  shared_count := shared_count + rows_affected;

  UPDATE public.koala_pilot_memory_receipts
  SET author_id = NULL
  WHERE space_id = target_space AND author_id = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  shared_count := shared_count + rows_affected;

  SELECT COALESCE(
    (
      SELECT sm."userId"
      FROM public.space_members sm
      WHERE sm."spaceId" = target_space AND sm."userId" <> target_user
      ORDER BY
        ('owner' = ANY(regexp_split_to_array(btrim(sm.role), '[[:space:]]*,[[:space:]]*'))) DESC,
        sm."createdAt" ASC,
        sm.id ASC
      LIMIT 1
    ),
    ''
  ) INTO fallback_owner;

  -- Note: memory_documents."userId" is bound into AES-GCM ciphertext AAD (ROW_OWNER) and has no
  -- user FK or API exposure, so shared memory_documents stay untouched to remain decryptable.
  UPDATE public.scratchpad_items
  SET "userId" = fallback_owner
  WHERE "spaceId" = target_space AND "memberUserId" IS NULL AND "userId" = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  shared_count := shared_count + rows_affected;

  UPDATE public.memory_suggestions
  SET "reviewerUserId" = NULL
  WHERE "spaceId" = target_space AND "reviewerUserId" = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  shared_count := shared_count + rows_affected;

  UPDATE public.koala_pilot_projects
  SET creator_id = NULL
  WHERE space_id = target_space AND creator_id = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  shared_count := shared_count + rows_affected;

  UPDATE public.koala_pilot_chats
  SET creator_id = NULL
  WHERE space_id = target_space AND creator_id = target_user;
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  shared_count := shared_count + rows_affected;

  UPDATE public.koala_pilot_sources
  SET creator_id = NULL
  WHERE creator_id = target_user
    AND (
      project_id IN (SELECT id FROM public.koala_pilot_projects WHERE space_id = target_space)
      OR chat_id IN (SELECT id FROM public.koala_pilot_chats WHERE space_id = target_space)
    );
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  shared_count := shared_count + rows_affected;

  UPDATE public.koala_pilot_chat_messages
  SET author_id = NULL, author_name = 'Ex collaboratore'
  WHERE author_id = target_user
    AND chat_id IN (SELECT id FROM public.koala_pilot_chats WHERE space_id = target_space);
  GET DIAGNOSTICS rows_affected = ROW_COUNT;
  shared_count := shared_count + rows_affected;

  IF always_record OR (personal_count + shared_count) > 0 THEN
    INSERT INTO public.koala_pilot_erasure_receipts (
      organization_id,
      space_id,
      space_name,
      deleted_personal,
      anonymized_shared
    ) VALUES (
      org_id,
      target_space,
      target_space_name,
      personal_count,
      shared_count
    );
  END IF;
END;
$$;

CREATE FUNCTION koala_pilot_on_space_delete_receipts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.koala_pilot_erasure_receipts
  SET space_name = OLD.name
  WHERE space_id = OLD.id;
  RETURN OLD;
END;
$$;

CREATE TRIGGER koala_pilot_space_delete_receipts
BEFORE DELETE ON public.spaces
FOR EACH ROW EXECUTE FUNCTION koala_pilot_on_space_delete_receipts();

REVOKE ALL ON FUNCTION
  koala_pilot_erase_person_in_space(text, text, text, boolean),
  koala_pilot_on_space_delete_receipts()
FROM PUBLIC;

COMMIT;
