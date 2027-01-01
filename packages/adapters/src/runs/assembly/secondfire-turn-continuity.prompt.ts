import { conversationalWorkTrigger } from "@secondfire/secondfire/work-continuity";

export const QUESTION_SERIES_CHECK =
  "Review the user's last answer and original request. If they still want the series, ask exactly the next unanswered question now with ask_user. Acknowledging one answer does not finish the series. Respect a pause, cancellation or change of subject. If finished, give the requested result. Do not repeat any action or question.";

function quotedThread(threadId: string): string {
  return threadId.replaceAll('"', "");
}

function continuityInstruction(threadId: string): string {
  const thread = quotedThread(threadId);
  return [
    "Writing a reply with no tool call ends the turn. Do not end on a promise, a progress note, or an apology while the work is unfinished.",
    "For a series the user explicitly wants one question at a time, call ask_user once per item with more_questions=true except on the last one. Before asking, put this series' own note in parked status with phase=waiting_user for this thread, then pass its ID as series_item_id. Reuse that note throughout the series. If the person pauses, cancels or changes course, park or close that note with scratchpad_update before replying and do not ask another question. Otherwise ask the next unanswered question immediately. After the last answer close the note and deliver the requested result.",
    "After remember or update_bot saves a correction from the user, continue that work in the same turn.",
    "Stop when the user pauses, cancels or changes the request, when the work is finished, when you are blocked and have called ask_user, or when you are waiting on another bot or a subagent and you have said what you are waiting for.",
    `Record the work on this chat's scratchpad. The first line of the item's notes is exactly one of: work-continuity: phase=in_progress thread="${thread}", work-continuity: phase=waiting_user thread="${thread}", work-continuity: phase=waiting_bot peer="Name" thread="${thread}", or work-continuity: phase=done thread="${thread}".`,
    "Keep the spent number when you rewrite the line. Do not reset it, and do not copy the line onto another chat.",
    "Use open with in_progress only while actively working. Waiting for an answer, even midway through a series, is parked with waiting_user. Use parked for other waits and done when finished. Keep any human note on the following lines.",
  ].join(" ");
}

/** Upstream wording that ends the turn with a report, and what it becomes while work is open. */
const CONTINUED_SENTENCES = [
  [
    "Tell them what they need from it, with",
    "Use this result to continue the open work. When you write to them, include",
  ],
  [
    "If they do not need anything else from you here",
    "Use this result to continue the open work. If none is open and they do not need anything else from you here",
  ],
] as const;

export function workContinuityInstruction(input: {
  trigger: string;
  guest: boolean;
  threadId: string;
  group: boolean;
  reserved: boolean;
  quiet: boolean;
  scratchpadOffered: boolean;
}): string | undefined {
  if (
    input.guest ||
    input.group ||
    input.reserved ||
    input.quiet ||
    !input.scratchpadOffered ||
    !conversationalWorkTrigger(input.trigger)
  ) {
    return undefined;
  }
  return continuityInstruction(input.threadId);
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
  if (intent !== "result" || inReplyTo !== "request") return prompt;
  const sentence = CONTINUED_SENTENCES.find(([report]) => prompt.includes(report));
  if (!sentence) return prompt;
  return [
    prompt.replace(sentence[0], () => sentence[1]),
    "Write to the user only when the work is finished, you are blocked, or you send a short message_user. If you are waiting on another bot, say what you are waiting for.",
  ].join("\n\n");
}

export function workContinueFollowUp(threadId: string): string {
  const thread = quotedThread(threadId);
  return [
    "The work is still open. Take the next step now with a tool. Do not stop after a promise or an apology.",
    `When it is finished, set the scratchpad note's first line to work-continuity: phase=done thread="${thread}" and mark the item done. Keep the spent number.`,
    `When you need the user, first park the note with work-continuity: phase=waiting_user thread="${thread}". Keep the spent number. Then call ask_user, passing series_item_id for a series.`,
    `When you are waiting on another bot, set work-continuity: phase=waiting_bot peer="Name" thread="${thread}" and say what you expect back. Keep the spent number.`,
  ].join(" ");
}

export function workMarkWaitingFollowUp(threadId: string): string {
  const thread = quotedThread(threadId);
  return [
    "You already sent a message to another bot or started a subagent, and the work is still marked in progress.",
    `Set the scratchpad note's first line to work-continuity: phase=waiting_bot peer="Name" thread="${thread}" (status parked) and say what you are waiting for. Keep the spent number.`,
    "Do not send another message about the same request.",
  ].join(" ");
}
