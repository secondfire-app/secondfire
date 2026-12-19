// The Koala checks the bot routes run, under short names in one import so bots.ts stays within
// its size limit.
export {
  assertCanChooseBotComputer as checkBotComputer,
  computerModeForDuplicate as duplicateComputerMode,
} from "@rakazo/db";
export { requireBotEditor } from "@rakazo/koala-pilot/data-levels";
