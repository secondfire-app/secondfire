ALTER TABLE "organization" ADD COLUMN "defaultBotComputerMode" TEXT
  CHECK ("defaultBotComputerMode" IN ('team', 'dedicated'));

ALTER TABLE "spaces" ADD COLUMN "defaultBotComputerMode" TEXT
  CHECK ("defaultBotComputerMode" IN ('team', 'dedicated'));
