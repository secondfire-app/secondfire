-- Secondfire keeps the external-link prompt until each person turns it off in Settings.
-- Runs right after upstream added the column on for everyone, so no one has chosen yet.
ALTER TABLE "user" ALTER COLUMN "openLinksWithoutPrompt" SET DEFAULT false;
UPDATE "user" SET "openLinksWithoutPrompt" = false WHERE "openLinksWithoutPrompt";
