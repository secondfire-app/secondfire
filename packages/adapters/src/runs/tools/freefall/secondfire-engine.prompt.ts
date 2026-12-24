export const SCREEN_CHANGED =
  "The remote screen changed. The session has stopped. Ask the person to review the screen and choose a new step. Never replay the previous action.";
export const ENGINE_STOPPED =
  "Secondfire stopped this managed action. Do not retry or use another input method. Ask the person to check the selected company, site and window.";
export const ENGINE_UNCERTAIN =
  "Secondfire cannot verify whether the action completed. Stop here. Do not repeat this action or use another input method. Tell the person what is uncertain.";
export const ENGINE_EXPIRED =
  "The managed action expired. Do not retry. Tell the person the proposal is no longer valid.";
export const PRIVATE_REQUIRED =
  "Freefall is off on this computer. Ask the person to choose “Private per bot” for this bot. Do not use another tool to reach the computer.";
export const PILOT_OFF =
  "Pilot is off for this bot. Do not retry or use another tool to reach the computer. Tell the person that the bot's owner can turn Pilot on.";
export const EXTERNAL_PROGRAM =
  "Pilot cannot use this bot's model because it runs in a separate program, such as Claude Code. Do not retry or use another tool to reach the computer. Ask the person to choose a model that Secondfire calls directly, subscriptions included.";
export const INVALID_ASSIGNMENT =
  "Freefall cannot verify the assignment. Ask the administrator to check the bot, user and company. Do not use another tool to reach the computer.";

export const LOGIN_CHANGED =
  "The login page changed before input. No credentials were submitted. Request a fresh saved login confirmation. Never reuse the previous approval.";
