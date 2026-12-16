import {
  decideWorkContinuation,
  workToolName,
  type WorkContinuationItem,
} from "@rakazo/koala-pilot/work-continuity";
import {
  WORK_CONTINUE_FOLLOW_UP,
  WORK_MARK_WAITING_FOLLOW_UP,
} from "../../runs/assembly/koala-turn-continuity.prompt.js";

const counts = new Map<string, number>();

export function workContinuationCount(runId: string): number {
  return counts.get(runId) ?? 0;
}

export function noteWorkContinuation(runId: string): void {
  counts.set(runId, workContinuationCount(runId) + 1);
}

export function clearWorkContinuation(runId: string): void {
  counts.delete(runId);
}

export function notedWorkTool(toolName: string, args: unknown): string {
  return workToolName(toolName, args);
}

export function createWorkContinuation(input: {
  runId: string;
  trigger: string;
  guest: boolean;
  loadItems: () => Promise<readonly WorkContinuationItem[]>;
}): (turn: {
  text: string;
  toolNames: readonly string[];
  aborted: boolean;
  pausePending: boolean;
}) => Promise<string | null> {
  return async (turn) => {
    let items: readonly WorkContinuationItem[] = [];
    try {
      items = await input.loadItems();
    } catch {
      items = [];
    }
    const decision = decideWorkContinuation({
      trigger: input.trigger,
      guest: input.guest,
      continuations: workContinuationCount(input.runId),
      aborted: turn.aborted,
      pausePending: turn.pausePending,
      text: turn.text,
      toolNames: turn.toolNames,
      items,
    });
    if (!decision) return null;
    noteWorkContinuation(input.runId);
    return decision === "mark-waiting" ? WORK_MARK_WAITING_FOLLOW_UP : WORK_CONTINUE_FOLLOW_UP;
  };
}
