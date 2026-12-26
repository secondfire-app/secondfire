-- Additive. A browser subscription cannot outlive its login.
CREATE TABLE web_push_devices (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  "sessionId" text NOT NULL UNIQUE REFERENCES "session"(id) ON DELETE CASCADE,
  ciphertext text NOT NULL,
  revision text NOT NULL,
  registered timestamptz NOT NULL DEFAULT clock_timestamp(),
  topic text,
  sent timestamptz
);
CREATE INDEX web_push_user ON web_push_devices ("userId", registered DESC);
ALTER TABLE web_push_devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY web_push_system ON web_push_devices USING ((SELECT app_rls_bypass()));
