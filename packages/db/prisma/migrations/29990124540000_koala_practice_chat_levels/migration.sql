-- Koala fork, chat di pratica (20/11/2026), livelli: the level of a document the consultant brings
-- into the chat of a practice. Additive: one function and one INSERT policy. No row is changed.
-- A company person chooses the level of what they upload through koala_artifact_levels_insert, as
-- everywhere else. The consultant is not a member of the space, so that policy does not admit
-- them: this one lets them choose, at upload, the level of their own document only. Changing a
-- level afterwards stays with the owner and the administrators (koala_artifact_levels_update).
BEGIN;

-- The file of a version this consultant brought by upload, as external content, into a chat
-- they may write in.
CREATE OR REPLACE FUNCTION koala_practice_chat_consultant_document(target TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.koala_source_versions v
    WHERE v."artifactId" = target AND v.origin = 'external' AND v.channel = 'upload'
      AND v."broughtByUserId" = NULLIF(current_setting('app.user_id', true), '')
      AND public.koala_practice_chat_consultant_upload(v."practiceId"))
$$;

DROP POLICY IF EXISTS koala_practice_chat_level ON koala_artifact_levels;
CREATE POLICY koala_practice_chat_level ON koala_artifact_levels FOR INSERT WITH CHECK (
  "spaceId" = NULLIF(current_setting('app.space_id', true), '')
  AND "uploadedByUserId" = NULLIF(current_setting('app.user_id', true), '')
  AND koala_practice_chat_consultant_document("artifactId"));

REVOKE ALL ON FUNCTION koala_practice_chat_consultant_document(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION koala_practice_chat_consultant_document(TEXT) TO rakazo_app;
COMMIT;
