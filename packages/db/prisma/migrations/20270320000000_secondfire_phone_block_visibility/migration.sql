-- Old writers omit both columns. Unattributed caller requests stay private.
ALTER TABLE phone_callback_blocks
  ADD COLUMN "callUserId" text REFERENCES "user"(id) ON DELETE SET NULL,
  ADD COLUMN version uuid NOT NULL DEFAULT gen_random_uuid();
