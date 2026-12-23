BEGIN;

CREATE POLICY koala_pilot_memory_documents ON memory_documents AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_pilot_insider("spaceId"));
CREATE POLICY koala_pilot_memory_revisions ON memory_revisions AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR EXISTS (SELECT 1 FROM memory_documents WHERE id = "documentId"));
CREATE POLICY koala_pilot_member_memory_documents ON member_memory_documents AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_pilot_insider("spaceId"));
CREATE POLICY koala_pilot_member_memory_revisions ON member_memory_revisions AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR EXISTS (
    SELECT 1 FROM member_memory_documents WHERE id = "documentId"
  ));
CREATE POLICY koala_pilot_memory_suggestions ON memory_suggestions AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_pilot_insider("spaceId"));
CREATE POLICY koala_pilot_scratchpad_items ON scratchpad_items AS RESTRICTIVE
  USING ((SELECT app_rls_bypass()) OR koala_pilot_insider("spaceId"));

ALTER TABLE koala_pilot_memory_entries ALTER COLUMN author_id DROP NOT NULL;
ALTER TABLE koala_pilot_memory_revisions ALTER COLUMN editor_id DROP NOT NULL;
ALTER TABLE koala_pilot_memory_receipts ALTER COLUMN author_id DROP NOT NULL;

CREATE TABLE koala_pilot_erasure_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text REFERENCES organization(id) ON DELETE CASCADE,
  space_id text REFERENCES spaces(id) ON DELETE SET NULL,
  deleted_personal integer NOT NULL CHECK (deleted_personal >= 0),
  anonymized_shared integer NOT NULL CHECK (anonymized_shared >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON koala_pilot_erasure_receipts (space_id, created_at DESC);
CREATE INDEX ON koala_pilot_erasure_receipts (organization_id, created_at DESC);

ALTER TABLE koala_pilot_erasure_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY koala_erasure_receipts_read ON koala_pilot_erasure_receipts FOR SELECT
  USING (
    (SELECT app_rls_bypass())
    OR (space_id IS NOT NULL AND koala_pilot_manages(space_id))
    OR (
      space_id IS NULL
      AND organization_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM spaces s
        JOIN member m ON m."organizationId" = s."organizationId"
        WHERE s.id = koala_pilot_actor_space()
          AND s."organizationId" = koala_pilot_erasure_receipts.organization_id
          AND koala_pilot_manages(s.id)
          AND m."userId" = koala_pilot_actor_user()
          AND regexp_split_to_array(btrim(m.role), '[[:space:]]*,[[:space:]]*') && ARRAY['owner', 'admin']
      )
    )
  );
-- No FORCE RLS and only a FOR SELECT policy: rakazo_app cannot INSERT/UPDATE/DELETE even with
-- app_rls_bypass(), while the NOSUPERUSER table owner writes receipts via SECURITY DEFINER.
GRANT SELECT ON koala_pilot_erasure_receipts TO rakazo_app;

CREATE FUNCTION koala_pilot_erase_person_in_space(
  target_space text,
  target_user text,
  target_email text DEFAULT NULL,
  always_record boolean DEFAULT false
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  org_id text;
  fallback_owner text;
  resolved_email text;
  rows_affected integer;
  personal_count integer := 0;
  shared_count integer := 0;
BEGIN
  SELECT s."organizationId" INTO org_id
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
      deleted_personal,
      anonymized_shared
    ) VALUES (
      org_id,
      target_space,
      personal_count,
      shared_count
    );
  END IF;
END;
$$;

CREATE FUNCTION koala_pilot_on_space_member_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.id LIKE 'default-space-member:%' THEN
    PERFORM pg_catalog.set_config(
      'koala.provisional_space_members',
      COALESCE(NULLIF(pg_catalog.current_setting('koala.provisional_space_members', true), ''), '|') || NEW.id || '|',
      true
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER koala_pilot_space_member_provisional
AFTER INSERT ON public.space_members
FOR EACH ROW EXECUTE FUNCTION koala_pilot_on_space_member_insert();

CREATE FUNCTION koala_pilot_on_space_member_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.id LIKE 'default-space-member:%'
    AND position(
      '|' || OLD.id || '|'
      IN COALESCE(pg_catalog.current_setting('koala.provisional_space_members', true), '')
    ) > 0 THEN
    RETURN OLD;
  END IF;
  IF EXISTS (SELECT 1 FROM public."user" u WHERE u.id = OLD."userId") THEN
    PERFORM public.koala_pilot_erase_person_in_space(OLD."spaceId", OLD."userId", NULL, true);
  ELSE
    PERFORM public.koala_pilot_erase_person_in_space(OLD."spaceId", OLD."userId", NULL, false);
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER koala_pilot_space_member_departure
BEFORE DELETE ON public.space_members
FOR EACH ROW EXECUTE FUNCTION koala_pilot_on_space_member_delete();

CREATE FUNCTION koala_pilot_on_user_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  target_space text;
  was_member boolean;
BEGIN
  FOR target_space IN
    SELECT DISTINCT candidate.space_id
    FROM (
      SELECT "spaceId" AS space_id FROM public.space_members WHERE "userId" = OLD.id
      UNION
      SELECT "spaceId" FROM public.member_memory_documents WHERE "memberUserId" = OLD.id
      UNION
      SELECT "spaceId" FROM public.memory_suggestions WHERE "proposerUserId" = OLD.id OR "reviewerUserId" = OLD.id
      UNION
      SELECT "spaceId" FROM public.scratchpad_items WHERE "userId" = OLD.id OR "memberUserId" = OLD.id
      UNION
      SELECT space_id FROM public.koala_pilot_memory_entries WHERE author_id = OLD.id
      UNION
      SELECT e.space_id FROM public.koala_pilot_memory_revisions r
      JOIN public.koala_pilot_memory_entries e ON e.id = r.entry_id
      WHERE r.editor_id = OLD.id
      UNION
      SELECT space_id FROM public.koala_pilot_memory_receipts WHERE author_id = OLD.id
      UNION
      SELECT space_id FROM public.koala_program_keys WHERE user_id = OLD.id
      UNION
      SELECT space_id FROM public.koala_pilot_projects WHERE creator_id = OLD.id
      UNION
      SELECT p.space_id FROM public.koala_pilot_project_people pp
      JOIN public.koala_pilot_projects p ON p.id = pp.project_id
      WHERE pp.user_id = OLD.id
      UNION
      SELECT space_id FROM public.koala_pilot_chats WHERE creator_id = OLD.id
      UNION
      SELECT c.space_id FROM public.koala_pilot_chat_people cp
      JOIN public.koala_pilot_chats c ON c.id = cp.chat_id
      WHERE cp.user_id = OLD.id
      UNION
      SELECT c.space_id FROM public.koala_pilot_chat_invites i
      JOIN public.koala_pilot_chats c ON c.id = i.chat_id
      WHERE i.accepted_user_id = OLD.id OR i.email = lower(OLD.email)
      UNION
      SELECT c.space_id FROM public.koala_pilot_chat_messages m
      JOIN public.koala_pilot_chats c ON c.id = m.chat_id
      WHERE m.author_id = OLD.id
      UNION
      SELECT COALESCE(p.space_id, c.space_id) FROM public.koala_pilot_sources src
      LEFT JOIN public.koala_pilot_projects p ON p.id = src.project_id
      LEFT JOIN public.koala_pilot_chats c ON c.id = src.chat_id
      WHERE src.creator_id = OLD.id
    ) candidate
    JOIN public.spaces s ON s.id = candidate.space_id
    WHERE candidate.space_id IS NOT NULL
      AND s."deletingAt" IS NULL
  LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.space_members sm
      WHERE sm."spaceId" = target_space AND sm."userId" = OLD.id
    ) INTO was_member;
    PERFORM public.koala_pilot_erase_person_in_space(target_space, OLD.id, lower(OLD.email), was_member);
  END LOOP;
  RETURN OLD;
END;
$$;

CREATE TRIGGER koala_pilot_user_deletion
BEFORE DELETE ON public."user"
FOR EACH ROW EXECUTE FUNCTION koala_pilot_on_user_delete();

REVOKE ALL ON FUNCTION
  koala_pilot_erase_person_in_space(text, text, text, boolean),
  koala_pilot_on_space_member_insert(),
  koala_pilot_on_space_member_delete(),
  koala_pilot_on_user_delete()
FROM PUBLIC;

COMMIT;
