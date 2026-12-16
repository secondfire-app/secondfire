import type { WorkContinuationItem } from "@rakazo/koala-pilot/work-continuity";
import { decideWorkContinuation, workToolName } from "@rakazo/koala-pilot/work-continuity";
import { getLogger } from "@rakazo/logging";
import {
  workContinueFollowUp,
  workMarkWaitingFollowUp,
} from "../../runs/assembly/koala-turn-continuity.prompt.js";
import { isExactNoResponse } from "../../runs/assembly/silent-reply.js";

export function notedWorkTool(toolName: string, args: unknown): string {
  return workToolName(toolName, args);
}

export function createWorkContinuation(input: {
  trigger: string;
  guest: boolean;
  threadId: string;
  group: boolean;
  reserved: boolean;
  quiet: boolean;
  scratchpadOffered: boolean;
  loadItems: () => Promise<readonly WorkContinuationItem[]>;
  noteSpent?: (items: readonly WorkContinuationItem[]) => Promise<void>;
}): (turn: {
  text: string;
  toolNames: readonly string[];
  aborted: boolean;
  pausePending: boolean;
}) => Promise<string | null> {
  let continuations = 0;
  return async (turn) => {
    let items: readonly WorkContinuationItem[] = [];
    try {
      items = await input.loadItems();
    } catch (error) {
      getLogger().warn("work_continuity.load_failed", { error });
      items = [];
    }
    const decision = decideWorkContinuation({
      trigger: input.trigger,
      guest: input.guest,
      continuations,
      aborted: turn.aborted,
      pausePending: turn.pausePending,
      text: turn.text,
      toolNames: turn.toolNames,
      items,
      threadId: input.threadId,
      group: input.group,
      reserved: input.reserved,
      quiet: input.quiet || isExactNoResponse(turn.text),
      scratchpadOffered: input.scratchpadOffered,
    });
    if (!decision) return null;
    continuations += 1;
    try {
      await input.noteSpent?.(items);
    } catch (error) {
      getLogger().warn("work_continuity.spent_failed", { error });
    }
    return decision === "mark-waiting"
      ? workMarkWaitingFollowUp(input.threadId)
      : workContinueFollowUp(input.threadId);
  };
}
