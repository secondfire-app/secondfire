import type { SpaceChangeKind } from "@rakazo/contracts";
import type { WorkContinuationItem, WorkStopReason } from "@rakazo/koala-pilot/work-continuity";
import {
  bumpWorkSpent,
  evaluateWorkContinuation,
  MAX_WORK_CONTINUATIONS_PER_ITEM,
  MAX_WORK_CONTINUATIONS_PER_RUN,
  markWorkStopped,
  workToolName,
} from "@rakazo/koala-pilot/work-continuity";
import { getLogger } from "@rakazo/logging";
import {
  workContinueFollowUp,
  workMarkWaitingFollowUp,
} from "../../runs/assembly/koala-turn-continuity.prompt.js";
import { signalScratchpadChange } from "../../runs/assembly/koala-work-signal.js";
import { isExactNoResponse } from "../../runs/assembly/silent-reply.js";

export function notedWorkTool(toolName: string, args: unknown): string {
  return workToolName(toolName, args);
}

export function createWorkContinuation(input: {
  trigger: string;
  guest: boolean;
  threadId: string;
  runId?: string;
  botId?: string;
  group: boolean;
  reserved: boolean;
  quiet: boolean;
  scratchpadOffered: boolean;
  loadItems: () => Promise<readonly WorkContinuationItem[]>;
  noteSpent?: (items: readonly WorkContinuationItem[]) => Promise<void>;
  noteStopped?: (
    items: readonly WorkContinuationItem[],
    stopReason: WorkStopReason,
  ) => Promise<void>;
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
    const decision = evaluateWorkContinuation({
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
    if (decision.action === "stop") {
      if (decision.stopReason) {
        getLogger().warn("work_continuity.cap_reached", {
          "work_continuity.stop_reason": decision.stopReason,
          "work_continuity.trigger": input.trigger,
          "work_continuity.continuations": continuations,
          "work_continuity.max_per_run": MAX_WORK_CONTINUATIONS_PER_RUN,
          "work_continuity.spent_max": decision.maxSpent,
          "work_continuity.max_per_item": MAX_WORK_CONTINUATIONS_PER_ITEM,
          "work_continuity.open_item_count": decision.openItemCount,
          "thread.id": input.threadId,
          ...(input.runId ? { "run.id": input.runId } : {}),
          ...(input.botId ? { "bot.id": input.botId } : {}),
        });
        try {
          await input.noteStopped?.(items, decision.stopReason);
        } catch (error) {
          getLogger().warn("work_continuity.stop_note_failed", { error });
        }
      }
      return null;
    }
    continuations += 1;
    try {
      await input.noteSpent?.(items);
    } catch (error) {
      getLogger().warn("work_continuity.spent_failed", { error });
    }
    return decision.action === "mark-waiting"
      ? workMarkWaitingFollowUp(input.threadId)
      : workContinueFollowUp(input.threadId);
  };
}

type ScratchpadStore = {
  scratchpadItem: {
    findMany: (args: {
      where: {
        spaceId: string;
        botId: string;
        memberUserId: string | null;
        status: { in: ["open", "parked"] };
      };
      select: { id: true; status: true; notes: true };
    }) => Promise<readonly WorkContinuationItem[]>;
    update: (args: { where: { id: string }; data: { notes: string } }) => Promise<unknown>;
  };
};

type SpaceEventPublisher = {
  publishSpaceChange?: (spaceId: string, kind: SpaceChangeKind) => Promise<unknown> | unknown;
};

/** Wire open-work continuation and cap-stop state updates for a model turn. */
export function createRunWorkContinuation(input: {
  prisma: ScratchpadStore;
  events: SpaceEventPublisher;
  spaceId: string;
  botId: string;
  runId: string;
  threadId: string;
  memberUserId: string | null;
  trigger: string;
  guest: boolean;
  group: boolean;
  reserved: boolean;
  quiet: boolean;
  scratchpadOffered: boolean;
}) {
  return createWorkContinuation({
    trigger: input.trigger,
    guest: input.guest,
    threadId: input.threadId,
    runId: input.runId,
    botId: input.botId,
    group: input.group,
    reserved: input.reserved,
    quiet: input.quiet,
    scratchpadOffered: input.scratchpadOffered,
    loadItems: () =>
      input.prisma.scratchpadItem.findMany({
        where: {
          spaceId: input.spaceId,
          botId: input.botId,
          memberUserId: input.memberUserId,
          status: { in: ["open", "parked"] },
        },
        select: { id: true, status: true, notes: true },
      }),
    noteSpent: async (rows) => {
      let changed = false;
      for (const item of rows) {
        if (!item.id) continue;
        const notes = bumpWorkSpent(item.notes ?? "", input.threadId);
        if (!notes) continue;
        await input.prisma.scratchpadItem.update({ where: { id: item.id }, data: { notes } });
        changed = true;
      }
      if (changed) signalScratchpadChange(input.events, input.spaceId);
    },
    noteStopped: async (rows, stopReason) => {
      let changed = false;
      for (const item of rows) {
        if (!item.id) continue;
        const notes = markWorkStopped(item.notes ?? "", input.threadId, stopReason);
        if (!notes) continue;
        await input.prisma.scratchpadItem.update({ where: { id: item.id }, data: { notes } });
        changed = true;
      }
      if (changed) signalScratchpadChange(input.events, input.spaceId);
    },
  });
}
