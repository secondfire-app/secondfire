BEGIN;
-- A hold leaves the run waiting and the effect unapproved. Older processes cannot approve
-- the effect while the new transaction still holds its receipt.
ALTER TABLE external_effects
  ADD COLUMN "homeSendId" text,
  ADD COLUMN "homeSendRevision" integer NOT NULL DEFAULT 0,
  ADD COLUMN "approvalDeadline" timestamp(3),
  ADD CONSTRAINT home_send_before_approval CHECK ("homeSendId" IS NULL OR status <> 'approved') NOT VALID;

-- No message, address, account label, file contents or session token in the receipt.
CREATE TABLE secondfire_home_sends (
  id text PRIMARY KEY,
  space_id text NOT NULL,
  user_id text NOT NULL,
  session_id text NOT NULL,
  thread_id text NOT NULL,
  bot_id text NOT NULL,
  run_id text NOT NULL,
  message_id text NOT NULL,
  block_index integer NOT NULL,
  effect_id text NOT NULL REFERENCES external_effects(id) ON DELETE CASCADE,
  accepted_at timestamptz NOT NULL,
  release_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('held', 'cancelled', 'authorized', 'invalid')),
  CHECK (release_at = accepted_at + interval '5 seconds')
);
CREATE UNIQUE INDEX home_send_once ON secondfire_home_sends (effect_id) WHERE state = 'held';
CREATE INDEX home_send_by_effect ON secondfire_home_sends (effect_id);

ALTER TABLE secondfire_home_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE secondfire_home_sends FORCE ROW LEVEL SECURITY;
CREATE POLICY home_send_tenant ON secondfire_home_sends
  USING (space_id = NULLIF(current_setting('app.space_id', true), '')
         AND user_id = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY home_send_system ON secondfire_home_sends
  USING ((SELECT app_rls_bypass()));

GRANT SELECT, INSERT, UPDATE ON secondfire_home_sends TO rakazo_app;
COMMIT;
