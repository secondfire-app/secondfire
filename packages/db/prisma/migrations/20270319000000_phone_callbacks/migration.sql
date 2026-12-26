-- Keep suppression independent of thread and Space deletion.
CREATE TABLE phone_callback_blocks (
  owner_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  destination text NOT NULL,
  PRIMARY KEY (owner_id, destination)
);
ALTER TABLE phone_callback_blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY phone_callback_system ON phone_callback_blocks USING ((SELECT app_rls_bypass()));

-- A write of uncertain outcome must also fence overlapping calls.
CREATE TABLE phone_callback_claims (
  call_id text PRIMARY KEY REFERENCES phone_calls(id) ON DELETE CASCADE,
  calendar_key text NOT NULL,
  starts timestamptz NOT NULL,
  ends timestamptz NOT NULL CHECK (ends > starts)
);
CREATE INDEX phone_callback_times ON phone_callback_claims (calendar_key, ends);
ALTER TABLE phone_callback_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY phone_callback_claim_system ON phone_callback_claims USING ((SELECT app_rls_bypass()));
