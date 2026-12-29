import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { resumedRequestNote } from "../runtime.prompt.js";
import { isHistoryReply, toHistory } from "./pi-runtime-history.js";
import { INTERVENING_HISTORY_RESUME_PROMPT } from "./secondfire-intervening-resume.prompt.js";

type HistoryEntry = AgentRunRequest["history"][number];

function entryRunId(entry: HistoryEntry | undefined): string | undefined {
  return entry?.runId ?? entry?.turn?.runId;
}

/**
 * Separates newly loaded history entries into those that genuinely predate a checkpoint with no
 * recorded history IDs (for example a strategic-initiative check-in) versus messages written AFTER
 * the checkpoint paused (for example another turn that ran in a brand-new chat while this question
 * waited). Entries without `createdAt` keep the upstream predating placement.
 */
export function splitPredatingAndInterveningHistory(
  addedHistory: readonly HistoryEntry[],
  restoredHistoryIds: readonly string[] | undefined,
  checkpointMessages: readonly { timestamp?: number }[],
): { predating: HistoryEntry[]; intervening: HistoryEntry[] } {
  if ((restoredHistoryIds?.length ?? 0) > 0 || addedHistory.length === 0) {
    return { predating: [], intervening: [...addedHistory] };
  }
  let checkpointAt = 0;
  for (const message of checkpointMessages) {
    if (typeof message.timestamp === "number" && message.timestamp > checkpointAt) {
      checkpointAt = message.timestamp;
    }
  }
  if (checkpointAt <= 0) {
    return { predating: [...addedHistory], intervening: [] };
  }
  const predating: HistoryEntry[] = [];
  const intervening: HistoryEntry[] = [];
  for (const entry of addedHistory) {
    const createdAt = entry.createdAt ? Date.parse(entry.createdAt) : Number.NaN;
    if (!Number.isNaN(createdAt) && createdAt >= checkpointAt) {
      intervening.push(entry);
    } else {
      predating.push(entry);
    }
  }
  return { predating, intervening };
}

/**
 * Replays newly loaded history around a restored checkpoint: genuinely predating history is
 * unshifted before the paused turn (preserving elie222/rakazo#8232), while post-checkpoint
 * intervening messages are appended after it so the resumed model sees them in chronological order.
 */
export function replayInterleavedResumeHistory(
  messages: AgentMessage[],
  options: {
    interleaved: boolean;
    addedHistory: readonly HistoryEntry[];
    restoredHistoryIds: readonly string[] | undefined;
    checkpointMessages: readonly { timestamp?: number }[];
    offeredToolNames: ReadonlySet<string>;
    deferredToolNames: ReadonlySet<string>;
  },
): {
  intervening: HistoryEntry[];
  replayed: Message[];
  interveningReplayedCount: number;
  historyPredatesCheckpoint: boolean;
} {
  const { predating, intervening } = splitPredatingAndInterveningHistory(
    options.addedHistory,
    options.restoredHistoryIds,
    options.checkpointMessages,
  );
  const predatingReplayed =
    options.interleaved && predating.length
      ? toHistory(predating, "", undefined, options.offeredToolNames, options.deferredToolNames)
      : [];
  const interveningReplayed =
    options.interleaved && intervening.length
      ? toHistory(intervening, "", undefined, options.offeredToolNames, options.deferredToolNames)
      : [];
  if (predatingReplayed.length > 0) messages.unshift(...predatingReplayed);
  if (interveningReplayed.length > 0) messages.push(...interveningReplayed);
  return {
    intervening,
    replayed: [...predatingReplayed, ...interveningReplayed] as Message[],
    interveningReplayedCount: interveningReplayed.length,
    historyPredatesCheckpoint: predatingReplayed.length > 0 && interveningReplayed.length === 0,
  };
}

/**
 * Keeps intervening chat activity written while a paused run waited — whether the last message is
 * a bot reply (with or without a stored transcript), a tool-step reply, a user/peer message, or a
 * system note — and appends a clear continuation turn (including the card choice when present) so
 * the resumed turn always sees what happened in the meantime without repeating questions or work.
 */
export function preserveInterveningResumeTail(
  messages: AgentMessage[],
  options: {
    runId: string;
    interveningHistory: readonly HistoryEntry[];
    replayedInterveningCount: number;
    resumeChoiceText?: string;
    resumedRequest?: AgentRunRequest;
  },
): { keepTrailingReply: boolean; handledChoiceFollowUp: boolean } {
  if (options.replayedInterveningCount === 0) {
    return { keepTrailingReply: false, handledChoiceFollowUp: false };
  }
  if (options.resumedRequest) {
    const { history, sourceMessageId } = options.resumedRequest;
    const source = sourceMessageId
      ? history.find((message) => message.id === sourceMessageId)
      : undefined;
    messages.push({
      role: "user",
      content: resumedRequestNote(source?.content),
      timestamp: Date.now(),
    });
    return { keepTrailingReply: true, handledChoiceFollowUp: false };
  }

  const tail = messages.at(-1) as (Message & { rakazoMessageId?: string }) | undefined;
  const trailingIsHistoryReply = isHistoryReply(tail);
  const trailingEntry = tail?.rakazoMessageId
    ? options.interveningHistory.find((entry) => entry.id === tail.rakazoMessageId)
    : undefined;
  const trailingOwner = entryRunId(trailingEntry);
  const trailingFromAnotherRun = Boolean(trailingOwner) && trailingOwner !== options.runId;

  const hasInterveningActivity = options.interveningHistory.some((entry) => {
    const owner = entryRunId(entry);
    if (owner && owner !== options.runId) return true;
    return entry.role === "user" || entry.role === "system";
  });

  if (!hasInterveningActivity) {
    return { keepTrailingReply: false, handledChoiceFollowUp: false };
  }
  // If an unowned or same-run historical reply trails (such as synthetic legacy fixtures), let
  // upstream trim it first; otherwise keep all intervening messages intact.
  if (trailingIsHistoryReply && !trailingFromAnotherRun) {
    return { keepTrailingReply: false, handledChoiceFollowUp: false };
  }

  const choice = options.resumeChoiceText?.trim();
  messages.push({
    role: "user",
    content: choice
      ? `${INTERVENING_HISTORY_RESUME_PROMPT}\n\n${choice}`
      : INTERVENING_HISTORY_RESUME_PROMPT,
    timestamp: Date.now(),
  });
  return { keepTrailingReply: true, handledChoiceFollowUp: Boolean(choice) };
}
