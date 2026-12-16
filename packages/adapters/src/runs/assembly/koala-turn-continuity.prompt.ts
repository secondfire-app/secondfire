const SKIP_TRIGGERS = new Set(["routine", "reaction", "webhook"]);

const TURN_CONTINUITY_INSTRUCTION = [
  "Writing a reply with no tool call ends the turn. Do not end on a promise, a progress note, or an apology while the work is unfinished.",
  "After remember or update_bot saves a correction from the user, continue that work in the same turn.",
  "Stop only when the work is finished, when you are blocked and have called ask_user, or when you are waiting on another bot or a subagent and you have said what you are waiting for.",
  'Record the work on the scratchpad. The first line of the item\'s notes is exactly one of: work-continuity: phase=in_progress, work-continuity: phase=waiting_user, work-continuity: phase=waiting_bot peer="Name", or work-continuity: phase=done.',
  "Use status open while it is in progress, parked while waiting, and done when it is finished. Keep any human note on the following lines.",
].join(" ");

const RELAY_SENTENCE = "Relay it to the user now, and include the actual substance";
const CONTINUE_SENTENCE = "Use this result to continue the open work, and include the actual substance";

export function workContinuityInstruction(input: {
  trigger: string;
  guest: boolean;
}): string | undefined {
  if (input.guest || SKIP_TRIGGERS.has(input.trigger)) return undefined;
  return TURN_CONTINUITY_INSTRUCTION;
}

/**
 * A result for this bot's own request should continue the open work.
 * Status updates and notes the bot did not ask for keep their original wording.
 */
export function continueOwnRequestWake(
  prompt: string,
  intent: string,
  inReplyTo: string | undefined,
): string {
  if (intent !== "result" || inReplyTo !== "request" || !prompt.includes(RELAY_SENTENCE)) {
    return prompt;
  }
  return [
    prompt.replace(RELAY_SENTENCE, CONTINUE_SENTENCE),
    "Use the result to continue the open work. Write to the user only when the work is finished, you are blocked, or you send a short message_user. If you are waiting on another bot, say what you are waiting for.",
  ].join("\n\n");
}

export const WORK_CONTINUE_FOLLOW_UP = [
  "The work is still open. Take the next step now with a tool. Do not stop after a promise or an apology.",
  "When it is finished, set the scratchpad note's first line to work-continuity: phase=done and mark the item done.",
  'When you need the user, call ask_user and set work-continuity: phase=waiting_user.',
  'When you are waiting on another bot, set work-continuity: phase=waiting_bot peer="Name" and say what you expect back.',
].join(" ");

export const WORK_MARK_WAITING_FOLLOW_UP = [
  "You already sent a message to another bot or started a subagent, and the work is still marked in progress.",
  'Set the scratchpad note\'s first line to work-continuity: phase=waiting_bot peer="Name" (status parked) and say what you are waiting for.',
  "Do not send another message about the same request.",
].join(" ");
