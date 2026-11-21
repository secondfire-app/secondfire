-- Koala fork, nome e ruolo (21/11/2026), approved by the owner: every agent has a person's name
-- and a role, a grey label beside the name («Mario», «Coordinatore»). An agent without a role
-- works as before. Reversible: dropping the column loses only the roles typed since.
BEGIN;
ALTER TABLE bots ADD COLUMN IF NOT EXISTS "koalaRole" TEXT NOT NULL DEFAULT '';
ALTER TABLE bots DROP CONSTRAINT IF EXISTS bots_koala_role_length;
ALTER TABLE bots ADD CONSTRAINT bots_koala_role_length CHECK (char_length("koalaRole")<=60);
COMMIT;
