-- One attempt per person and provider, written before a number is bought and removed only once
-- it is known what became of it. No foreign keys: a number stays paid for after its person or
-- Space is gone.
CREATE TABLE phone_line_purchases (
  "userId" text NOT NULL,
  provider text NOT NULL,
  -- The provider keeps it as the number's name, so a purchase can be found without its answer.
  id uuid NOT NULL UNIQUE,
  "spaceId" text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  -- Only what the provider answered to this purchase.
  "externalId" text,
  number text,
  giving_back boolean NOT NULL DEFAULT false,
  PRIMARY KEY ("userId", provider)
);
ALTER TABLE phone_line_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY phone_line_purchase_system ON phone_line_purchases USING ((SELECT app_rls_bypass()));

-- Calls on which the other side said something nobody has checked yet for a request not to be
-- called again. Their number is not called meanwhile.
CREATE TABLE phone_callback_checks (
  call_id text PRIMARY KEY REFERENCES phone_calls(id) ON DELETE CASCADE,
  "spaceId" text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  destination text NOT NULL
);
CREATE INDEX phone_callback_check_numbers ON phone_callback_checks ("spaceId", destination);
ALTER TABLE phone_callback_checks ENABLE ROW LEVEL SECURITY;
CREATE POLICY phone_callback_check_system ON phone_callback_checks USING ((SELECT app_rls_bypass()));
