import { escapePromptData } from "@secondfire/contracts";
import { sliceWellFormed } from "@secondfire/core";

export interface OpenWaitingQuestion {
  kind: "question" | "approval" | "secret";
  text: string;
  detail?: string;
}

const QUESTION_TEXT_MAX_CHARS = 300;
const QUESTION_DETAIL_MAX_CHARS = 400;

function clip(value: string, maxChars: number): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) return normalized;
  return `${sliceWellFormed(normalized, maxChars - 1).trimEnd()}…`;
}

/**
 * Per-turn prompt note injected when a private-chat turn starts while another paused turn still
 * has an unanswered question or approval card open in the same chat.
 */
export function openWaitingQuestionsPrompt(
  questions: readonly OpenWaitingQuestion[],
): string | undefined {
  if (questions.length === 0) return undefined;
  const lines = questions.map((item) => {
    const text = escapePromptData(clip(item.text, QUESTION_TEXT_MAX_CHARS));
    const detail = item.detail
      ? ` — ${escapePromptData(clip(item.detail, QUESTION_DETAIL_MAX_CHARS))}`
      : "";
    return `- [${item.kind}] ${text}${detail}`;
  });
  return [
    "<open_waiting_questions>",
    "Another paused turn in this chat is still waiting for the user to answer the open prompt(s) below. Do not ask the same question again and do not repeat or duplicate the related operation.",
    ...lines,
    "</open_waiting_questions>",
  ].join("\n");
}
