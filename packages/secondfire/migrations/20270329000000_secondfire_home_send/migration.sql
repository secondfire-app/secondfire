-- One statement so losing the table lock leaves no partial schema or privileges.
DO $$
BEGIN
  -- The deferred guard must be in place before Home can offer a reservation.
  ALTER TABLE external_effects
    ADD COLUMN "homeSendId" text,
    ADD COLUMN "homeSendRevision" integer NOT NULL DEFAULT 0,
    ADD COLUMN "approvalDeadline" timestamp(3);

  -- No message, address, account label, file contents or session token in the receipt.
  CREATE TABLE pilot_home_sends (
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
  CREATE UNIQUE INDEX home_send_once ON pilot_home_sends (effect_id) WHERE state = 'held';
  CREATE INDEX home_send_by_effect ON pilot_home_sends (effect_id);

  ALTER TABLE pilot_home_sends ENABLE ROW LEVEL SECURITY;
  ALTER TABLE pilot_home_sends FORCE ROW LEVEL SECURITY;
  CREATE POLICY home_send_tenant ON pilot_home_sends
    USING (space_id = NULLIF(current_setting('app.space_id', true), '')
           AND user_id = NULLIF(current_setting('app.user_id', true), ''));
  CREATE POLICY home_send_system ON pilot_home_sends
    USING ((SELECT app_rls_bypass()));

  GRANT SELECT, INSERT, UPDATE ON pilot_home_sends TO rakazo_app;
END
$$;
