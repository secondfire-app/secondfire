/**
 * Koala fork: an installation that turns on no computer for its agents (SANDBOX_PROVIDER=none,
 * or a provider whose key is missing). The provider's message names the setting for the
 * administrator, so it stays in the run's details; the chat says it in plain words.
 */
export const KOALA_NO_COMPUTER_RUN_ERROR =
  "This agent has no computer turned on in this installation. Ask for something that does not need a computer, or ask the administrator to turn computers on.";

/** What the model reads when a tool needs the computer this installation does not have. */
export const KOALA_NO_COMPUTER_TOOL_ERROR =
  "This agent has no computer in this installation, so it cannot run commands, read or write files, or use a browser. Tell the person so in one sentence, then do what you can without a computer, such as writing the content in your reply.";

// The no-computer provider's two messages: "Computers unavailable. Set SANDBOX_PROVIDER=docker …"
// and "Computers unavailable: <KEY> is required for SANDBOX_PROVIDER=<kind>."
const NO_COMPUTER_PROVIDER_MESSAGE = /^Computers unavailable[.:][^\n]*\bSANDBOX_PROVIDER=/;

/** Whether a run error says only that this installation has no computer for the agent. */
export function isKoalaNoComputerRunError(message: string | null | undefined): boolean {
  const trimmed = message?.trim() ?? "";
  return trimmed === KOALA_NO_COMPUTER_TOOL_ERROR || NO_COMPUTER_PROVIDER_MESSAGE.test(trimmed);
}
