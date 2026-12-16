export {
  markerLine,
  parseWorkMarker,
  pickWorkStatus,
  reopenWaitingBotNotes,
  scratchpadStatusForPhase,
  visibleWorkNotes,
  workPhase,
  type WorkPhase,
  type WorkStatus,
} from "@rakazo/koala-brand/work-continuity";

import { workPhase, type WorkPhase } from "@rakazo/koala-brand/work-continuity";

/** Hard cap for one model loop. A later attempt of the same run starts again at zero. */
export const MAX_WORK_CONTINUATIONS_PER_RUN = 3;

const SKIP_TRIGGERS = new Set(["routine", "reaction", "webhook"]);
const BLOCKING_TOOLS = new Set(["ask_user", "request_takeover"]);
const HANDOFF_TOOLS = new Set(["message_bot", "run_subagent"]);
const CORRECTION_TOOLS = new Set(["remember", "update_bot"]);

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

const BARE_COMPLETION = /^(done|fatto|ok|okay|finished|completato)\.?$/i;

export type WorkContinuation = "continue" | "mark-waiting";

export type WorkContinuationItem = {
  status: string;
  notes: string | null;
};

export function workToolName(toolName: string, args: unknown): string {
  if (toolName === "use_tool" && args && typeof args === "object" && "name" in args) {
    const inner = (args as { name?: unknown }).name;
    if (typeof inner === "string" && inner.trim()) return inner.trim();
  }
  return toolName;
}

function promisesMoreWork(text: string): boolean {
  const lower = text.toLowerCase();
  return PROMISE_PHRASES.some((phrase) => lower.includes(phrase));
}

function correctionShouldResume(text: string, tools: readonly string[]): boolean {
  if (tools.length === 0 || !tools.every((name) => CORRECTION_TOOLS.has(name))) return false;
  if (BARE_COMPLETION.test(text.trim())) return false;
  return text.trim().length <= 280;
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
}): WorkContinuation | null {
  const tools = input.toolNames.filter((name) => name !== "use_tool");
  if (
    input.aborted ||
    input.pausePending ||
    input.guest ||
    SKIP_TRIGGERS.has(input.trigger) ||
    input.continuations >= MAX_WORK_CONTINUATIONS_PER_RUN ||
    tools.some((name) => BLOCKING_TOOLS.has(name))
  ) {
    return null;
  }
  const phases = input.items.map((item) => workPhase(item)).filter((phase): phase is WorkPhase =>
    Boolean(phase),
  );
  const inProgress = phases.includes("in_progress");
  const handedOff = tools.some((name) => HANDOFF_TOOLS.has(name));
  if (inProgress) return handedOff ? "mark-waiting" : "continue";
  if (handedOff) return null;
  if (phases.includes("waiting_user") || phases.includes("waiting_bot")) return null;
  if (promisesMoreWork(input.text)) return "continue";
  if (correctionShouldResume(input.text, tools)) return "continue";
  return null;
}
