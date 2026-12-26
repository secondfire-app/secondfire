-- Additive. Delivery requires a live login. Password changes may replace that login.
CREATE TABLE pilot_web_push_devices (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  "sessionId" text NOT NULL UNIQUE,
  ciphertext text NOT NULL,
  revision text NOT NULL,
  registered timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, revision)
);
CREATE INDEX pilot_web_push_user ON pilot_web_push_devices ("userId", registered DESC);
ALTER TABLE pilot_web_push_devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY pilot_web_push_system ON pilot_web_push_devices USING ((SELECT app_rls_bypass()));

-- Login replacement can delete the old session before creating its successor.
-- Delivery always joins the live session, just as desktop push does.
CREATE TABLE pilot_web_push_deliveries (
  id text PRIMARY KEY,
  device text NOT NULL,
  revision text NOT NULL,
  space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  details jsonb NOT NULL,
  expires timestamptz NOT NULL,
  attempt integer NOT NULL DEFAULT 0,
  due timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished boolean NOT NULL DEFAULT false,
  FOREIGN KEY (device, revision) REFERENCES pilot_web_push_devices(id, revision) ON DELETE CASCADE
);
CREATE INDEX pilot_web_push_expiry ON pilot_web_push_deliveries(expires);
CREATE INDEX pilot_web_push_device ON pilot_web_push_deliveries(device, revision);
ALTER TABLE pilot_web_push_deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY pilot_web_push_delivery_system ON pilot_web_push_deliveries USING ((SELECT app_rls_bypass()));
