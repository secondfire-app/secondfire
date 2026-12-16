export {
  bumpWorkSpent,
  markerLine,
  parseWorkMarker,
  pickWorkStatus,
  reopenWaitingBotNotes,
  scratchpadStatusForPhase,
  visibleWorkNotes,
  type WorkMarker,
  type WorkPhase,
  type WorkStatus,
  workPhase,
} from "@rakazo/koala-brand/work-continuity";

import { parseWorkMarker } from "@rakazo/koala-brand/work-continuity";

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
const HANDOFF_TOOLS = new Set(["message_bot", "run_subagent", "handoff_to_bot"]);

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
};

export function conversationalWorkTrigger(trigger: string): boolean {
  return CONTINUITY_TRIGGERS.has(trigger);
}

export function workToolName(toolName: string, args: unknown): string {
  if (toolName === "use_tool" && args && typeof args === "object" && "name" in args) {
    const inner = (args as { name?: unknown }).name;
    if (typeof inner === "string" && inner.trim()) return inner.trim();
  }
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
  if (item.status === "done") return { ...parsed, phase: "done" as const };
  return parsed;
}

/**
 * Whether a text-only stop should start another step.
 * `continuations` is how many restarts this run has already scheduled.
 */
export function decideWorkContinuation(input: {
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
}): "continue" | "mark-waiting" | null {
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
    input.continuations >= MAX_WORK_CONTINUATIONS_PER_RUN ||
    tools.some((name) => BLOCKING_TOOLS.has(name))
  ) {
    return null;
  }
  const markers = input.items
    .map((item) => readItem(item, input.threadId))
    .filter((marker) => marker !== null);
  const progress = markers.filter((marker) => marker.phase === "in_progress");
  if (
    progress.length > 0 &&
    progress.every((marker) => marker.spent >= MAX_WORK_CONTINUATIONS_PER_ITEM)
  ) {
    return null;
  }
  const handedOff = tools.some((name) => HANDOFF_TOOLS.has(name));
  if (progress.length > 0) return handedOff ? "mark-waiting" : "continue";
  if (handedOff) return null;
  if (markers.some((marker) => marker.phase === "waiting_user" || marker.phase === "waiting_bot")) {
    return null;
  }
  if (promisesMoreWork(input.text)) return "continue";
  return null;
}
