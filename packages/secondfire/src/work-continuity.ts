export {
  bumpWorkSpent,
  markerLine,
  markWorkStopped,
  parseWorkMarker,
  pickWorkStatus,
  reopenWaitingBotNotes,
  scratchpadStatusForPhase,
  visibleWorkNotes,
  type WorkMarker,
  type WorkPhase,
  type WorkStatus,
  type WorkStopReason,
  workPhase,
} from "@secondfire/secondfire-brand/work-continuity";

import type { WorkStopReason } from "@secondfire/secondfire-brand/work-continuity";
import { parseWorkMarker } from "@secondfire/secondfire-brand/work-continuity";

/** Hard cap for one model loop. A later wake of the same run starts again at zero. */
export const MAX_WORK_CONTINUATIONS_PER_RUN = 3;

/** Hard cap for one scratchpad item, across wakes. Three wakes of three steps. */
export const MAX_WORK_CONTINUATIONS_PER_ITEM = 9;

const CONTINUITY_TRIGGERS = new Set([
  "user",
  "follow_up",
  "resume",
  "bot_message",
  "helper_result",
]);
const BLOCKING_TOOLS = new Set(["ask_user", "request_takeover"]);
const HANDOFF_TOOLS = new Set(["message_bot", "run_subagent", "message_group"]);

const PROMISE_PHRASES = [
  "proseguo",
  "ci vorranno alcuni minuti",
  "ora procedo",
  "continuo autonomamente",
  "sarò più veloce",
  "devo essere io a far avanzare",
  "non aspetto nulla",
  "i'll continue",
  "i will continue",
  "i'll proceed",
  "i will proceed",
  "continuing on my own",
  "this will take a few minutes",
  "i am not waiting",
  "i'm not waiting",
];

export type WorkContinuationItem = {
  id?: string;
  status: string;
  notes: string | null;
  updatedAt?: Date;
};

export function conversationalWorkTrigger(trigger: string): boolean {
  return CONTINUITY_TRIGGERS.has(trigger);
}

export function workToolName(toolName: string, args: unknown): string {
  const given = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
  if (toolName === "use_tool" && typeof given.name === "string" && given.name.trim())
    return given.name.trim();
  // Only a group message addressed to a bot hands work over; the others are plain posts.
  if (toolName === "message_group" && !given.bot_id) return "message_group:post";
  return toolName;
}

function isLetter(char: string | undefined): boolean {
  return char !== undefined && char.toLowerCase() !== char.toUpperCase();
}

/** A promise phrase, not a refusal and not a longer word that merely starts with the phrase. */
function phraseHit(text: string, phrase: string): boolean {
  let from = 0;
  while (from < text.length) {
    const index = text.indexOf(phrase, from);
    if (index < 0) return false;
    const before = text.slice(Math.max(0, index - 4), index);
    const negated = before.endsWith("non ") || before.endsWith("not ");
    if (!negated && !isLetter(text[index + phrase.length])) return true;
    from = index + phrase.length;
  }
  return false;
}

function promisesMoreWork(text: string): boolean {
  const lower = text.toLowerCase();
  return PROMISE_PHRASES.some((phrase) => phraseHit(lower, phrase));
}

function readItem(item: WorkContinuationItem, threadId: string) {
  const parsed = parseWorkMarker((item.notes ?? "").split("\n")[0] ?? "");
  if (!parsed) return null;
  if (parsed.threadId && parsed.threadId !== threadId) return null;
  return {
    ...parsed,
    id: item.id,
    status: item.status,
    phase: item.status === "done" ? ("done" as const) : parsed.phase,
  };
}

type WorkContinuationInput = {
  questionSeries?: { itemId?: string };
  trigger: string;
  guest: boolean;
  continuations: number;
  aborted: boolean;
  pausePending: boolean;
  text: string;
  toolNames: readonly string[];
  items: readonly WorkContinuationItem[];
  threadId: string;
  group: boolean;
  reserved: boolean;
  quiet: boolean;
  scratchpadOffered: boolean;
};

type WorkContinuationDecision =
  | { action: "continue" | "mark-waiting" | "check-questions" }
  | {
      action: "stop";
      stopReason?: WorkStopReason;
      openItemCount: number;
      maxSpent: number;
    };

/**
 * Evaluate whether a text-only stop should start another step, and report when a cap
 * stopped open work that would otherwise have continued.
 */
export function evaluateWorkContinuation(input: WorkContinuationInput): WorkContinuationDecision {
  const tools = input.toolNames.filter((name) => name !== "use_tool");
  if (
    input.aborted ||
    input.pausePending ||
    input.guest ||
    input.group ||
    input.reserved ||
    input.quiet ||
    !input.scratchpadOffered ||
    !conversationalWorkTrigger(input.trigger) ||
    tools.some((name) => BLOCKING_TOOLS.has(name))
  ) {
    return { action: "stop", openItemCount: 0, maxSpent: 0 };
  }
  const markers = input.items
    .map((item) => readItem(item, input.threadId))
    .filter((marker) => marker !== null);
  const progress = markers.filter((marker) => marker.phase === "in_progress");
  const openItemCount = progress.length;
  const maxSpent = progress.reduce((max, marker) => Math.max(max, marker.spent), 0);
  const handedOff = tools.some((name) => HANDOFF_TOOLS.has(name));
  if (input.questionSeries) {
    const { itemId } = input.questionSeries;
    const only = markers.length === 1 ? markers[0] : undefined;
    const scoped =
      only && only.threadId === input.threadId && (itemId === undefined || itemId === only.id);
    // A series answer must not suppress ordinary work or select among competing notes.
    const active = scoped && only.status === "open" && only.phase === "in_progress";
    if (!active) {
      const linkedWait =
        scoped && itemId !== undefined && only.status === "parked" && only.phase === "waiting_user";
      const untracked = itemId === undefined && markers.length === 0;
      if (
        (linkedWait || untracked) &&
        input.trigger === "user" &&
        input.continuations === 0 &&
        input.toolNames.length === 0
      )
        return { action: "check-questions" };
      return { action: "stop", openItemCount, maxSpent };
    }
  }
  if (progress.length > 0) {
    if (progress.every((marker) => marker.spent >= MAX_WORK_CONTINUATIONS_PER_ITEM)) {
      return { action: "stop", stopReason: "item_cap", openItemCount, maxSpent };
    }
    if (input.continuations >= MAX_WORK_CONTINUATIONS_PER_RUN) {
      return { action: "stop", stopReason: "run_cap", openItemCount, maxSpent };
    }
    return { action: handedOff ? "mark-waiting" : "continue" };
  }
  if (handedOff) return { action: "stop", openItemCount, maxSpent };
  if (markers.some((marker) => marker.phase === "waiting_user" || marker.phase === "waiting_bot")) {
    return { action: "stop", openItemCount, maxSpent };
  }
  if (promisesMoreWork(input.text)) {
    if (input.continuations >= MAX_WORK_CONTINUATIONS_PER_RUN) {
      return { action: "stop", stopReason: "run_cap", openItemCount, maxSpent };
    }
    return { action: "continue" };
  }
  return { action: "stop", openItemCount, maxSpent };
}

/**
 * Whether a text-only stop should start another step.
 * `continuations` is how many restarts this run has already scheduled.
 */
export function decideWorkContinuation(
  input: WorkContinuationInput,
): "continue" | "mark-waiting" | "check-questions" | null {
  const decision = evaluateWorkContinuation(input);
  return decision.action === "stop" ? null : decision.action;
}
