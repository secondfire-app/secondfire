import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { isHistoryReply } from "./pi-runtime-history.js";
import { INTERVENING_HISTORY_RESUME_PROMPT } from "./secondfire-intervening-resume.prompt.js";

/**
 * When a resumed run appends intervening turns written by another run that completed while it
 * waited, keep a trailing historical assistant reply in context instead of popping it. If no card
 * answer will follow as the final user turn, append a short continuation turn so the model resumes
 * from a user message while seeing everything that happened in the meantime.
 */
export function preserveInterveningResumeTail(
  messages: AgentMessage[],
  options: {
    runId: string;
    addedHistory: readonly AgentRunRequest["history"][number][];
    historyPredatesCheckpoint: boolean;
    replayedCount: number;
    hasChoiceFollowUp: boolean;
  },
): boolean {
  if (options.historyPredatesCheckpoint || options.replayedCount === 0) return false;
  const tail = messages.at(-1) as (Message & { rakazoMessageId?: string }) | undefined;
  if (!isHistoryReply(tail)) return false;
  const trailingEntry = tail?.rakazoMessageId
    ? options.addedHistory.find((entry) => entry.id === tail.rakazoMessageId)
    : undefined;
  const fromAnotherRun =
    Boolean(trailingEntry?.turn?.runId) && trailingEntry!.turn!.runId !== options.runId;
  if (!fromAnotherRun) return false;
  if (!options.hasChoiceFollowUp) {
    messages.push({
      role: "user",
      content: INTERVENING_HISTORY_RESUME_PROMPT,
      timestamp: Date.now(),
    });
  }
  return true;
}
