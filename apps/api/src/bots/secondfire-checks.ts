// The Koala checks the bot routes run, under short names in one import so bots.ts stays within
// its size limit.
export {
  assertCanChooseBotComputer as checkBotComputer,
  computerModeForDuplicate as duplicateComputerMode,
} from "@secondfire/db";
export { requireBotEditor } from "@secondfire/secondfire/data-levels";
