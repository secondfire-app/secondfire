-- Koala fork: foreign-key cascades must not erase a read-only attachment through its root.
BEGIN;
DROP POLICY IF EXISTS koala_chats_artifact_family_delete ON artifacts;
CREATE POLICY koala_chats_artifact_family_delete ON artifacts AS RESTRICTIVE FOR DELETE USING (
  (SELECT app_rls_bypass()) OR koala_chats_can_write_artifact_family(id)
);
COMMIT;
