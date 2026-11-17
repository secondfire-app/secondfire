-- Koala fork: existing message-scoped oversight may display an attachment in that message.
-- Worker and computer-browser reads still apply full-readership origin filters explicitly.
-- Keep the stage-two artifact visibility and mutation policies; do not broaden their audience.
BEGIN;
DROP POLICY IF EXISTS koala_use_visibility ON artifacts;
COMMIT;
