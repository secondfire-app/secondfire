import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { SpaceChangeKind } from "@secondfire/contracts";
import { getLogger } from "@secondfire/logging";
import type { WorkContinuationItem, WorkStopReason } from "@secondfire/secondfire/work-continuity";
import {
  bumpWorkSpent,
  evaluateWorkContinuation,
  MAX_WORK_CONTINUATIONS_PER_ITEM,
  MAX_WORK_CONTINUATIONS_PER_RUN,
  markWorkStopped,
  workToolName,
} from "@secondfire/secondfire/work-continuity";
import {
  QUESTION_SERIES_CHECK,
  workContinueFollowUp,
  workMarkWaitingFollowUp,
} from "../../runs/assembly/secondfire-turn-continuity.prompt.js";
import { signalScratchpadChange } from "../../runs/assembly/secondfire-work-signal.js";
import { isExactNoResponse } from "../../runs/assembly/silent-reply.js";

/** Only the first reply immediately after a single, explicitly marked question qualifies. */
export function answeredSeriesItem(
  messages: readonly AgentMessage[],
): { itemId?: string } | undefined {
  const answer = messages.at(-2);
  const question = messages.at(-3);
  if (
    answer?.role !== "toolResult" ||
    answer.toolName !== "ask_user" ||
    answer.isError ||
    question?.role !== "assistant"
  )
    return undefined;
  const calls = question.content.filter((part) => part.type === "toolCall");
  const call = calls[0];
  if (
    calls.length !== 1 ||
    call?.name !== "ask_user" ||
    call.id !== answer.toolCallId ||
    call.arguments.more_questions !== true
  )
    return undefined;
  const id = call.arguments.series_item_id;
  if (id === undefined) return {};
  return typeof id === "string" && id.trim() ? { itemId: id } : undefined;
}

export function notedWorkTool(toolName: string, args: unknown): string {
  return workToolName(toolName, args);
}

type WorkWriteResult = {
  attempted: number;
  updated: number;
};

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
  noteSpent?: (items: readonly WorkContinuationItem[]) => Promise<WorkWriteResult> | Promise<void>;
  noteStopped?: (
    items: readonly WorkContinuationItem[],
    stopReason: WorkStopReason,
  ) => Promise<WorkWriteResult> | Promise<void>;
}): (turn: {
  text: string;
  toolNames: readonly string[];
  aborted: boolean;
  pausePending: boolean;
  questionSeries?: { itemId?: string };
}) => Promise<string | null> {
  let checkedSeries = false;
  let continuations = 0;
  const baseLogFields = {
    "work_continuity.trigger": input.trigger,
    "thread.id": input.threadId,
    ...(input.runId ? { "run.id": input.runId } : {}),
    ...(input.botId ? { "bot.id": input.botId } : {}),
  };
  return async (turn) => {
    if (checkedSeries) return null;
    let items: readonly WorkContinuationItem[] = [];
    try {
      items = await input.loadItems();
    } catch (error) {
      getLogger().warn("work_continuity.load_failed", { error });
      if (turn.questionSeries) return null;
      items = [];
    }
    const decision = evaluateWorkContinuation({
      trigger: input.trigger,
      guest: input.guest,
      questionSeries: turn.questionSeries,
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
    if (decision.action === "check-questions") {
      checkedSeries = true;
      return QUESTION_SERIES_CHECK;
    }
    if (decision.action === "stop") {
      if (decision.stopReason) {
        let stopWrite: WorkWriteResult | undefined;
        try {
          stopWrite = (await input.noteStopped?.(items, decision.stopReason)) ?? undefined;
        } catch (error) {
          getLogger().warn("work_continuity.stop_note_failed", {
            ...baseLogFields,
            "work_continuity.stop_reason": decision.stopReason,
            error,
          });
          return null;
        }
        if (stopWrite && stopWrite.updated < stopWrite.attempted) {
          getLogger().warn("work_continuity.stop_conflict", {
            ...baseLogFields,
            "work_continuity.stop_reason": decision.stopReason,
            "work_continuity.attempted": stopWrite.attempted,
            "work_continuity.updated": stopWrite.updated,
          });
          if (stopWrite.attempted > 0 && stopWrite.updated === 0) return null;
        }
        getLogger().warn("work_continuity.cap_reached", {
          ...baseLogFields,
          "work_continuity.stop_reason": decision.stopReason,
          "work_continuity.continuations": continuations,
          "work_continuity.max_per_run": MAX_WORK_CONTINUATIONS_PER_RUN,
          "work_continuity.spent_max": decision.maxSpent,
          "work_continuity.max_per_item": MAX_WORK_CONTINUATIONS_PER_ITEM,
          "work_continuity.open_item_count": decision.openItemCount,
        });
      }
      return null;
    }
    let spentWrite: WorkWriteResult | undefined;
    try {
      spentWrite = (await input.noteSpent?.(items)) ?? undefined;
    } catch (error) {
      getLogger().warn("work_continuity.spent_failed", {
        ...baseLogFields,
        "work_continuity.continuations": continuations,
        error,
      });
      return null;
    }
    if (spentWrite && spentWrite.updated < spentWrite.attempted) {
      getLogger().warn("work_continuity.spent_conflict", {
        ...baseLogFields,
        "work_continuity.continuations": continuations,
        "work_continuity.attempted": spentWrite.attempted,
        "work_continuity.updated": spentWrite.updated,
      });
      if (spentWrite.attempted > 0 && spentWrite.updated === 0) return null;
    }
    continuations += 1;
    return decision.action === "mark-waiting"
      ? workMarkWaitingFollowUp(input.threadId)
      : workContinueFollowUp(input.threadId);
  };
}

type ScratchpadTx = {
  scratchpadItem: {
    updateMany: (args: {
      where: {
        id: string;
        spaceId: string;
        botId: string;
        memberUserId: string | null;
        status: string;
        notes: string;
        updatedAt?: Date;
      };
      data: { notes: string };
    }) => Promise<{ count: number }>;
  };
};

type ScratchpadStore = ScratchpadTx & {
  scratchpadItem: ScratchpadTx["scratchpadItem"] & {
    findMany: (args: {
      where: {
        spaceId: string;
        botId: string;
        memberUserId: string | null;
        status: { in: ["open", "parked"] };
      };
      select: { id: true; status: true; notes: true; updatedAt: true };
    }) => Promise<readonly WorkContinuationItem[]>;
  };
  $transaction: <T>(work: (tx: ScratchpadTx) => Promise<T>) => Promise<T>;
};

type SpaceEventPublisher = {
  publishSpaceChange?: (spaceId: string, kind: SpaceChangeKind) => Promise<unknown> | unknown;
};

async function updateScopedWorkNotes(
  input: {
    prisma: ScratchpadStore;
    events: SpaceEventPublisher;
    spaceId: string;
    botId: string;
    memberUserId: string | null;
  },
  rows: readonly WorkContinuationItem[],
  nextNotes: (item: WorkContinuationItem) => string | null,
): Promise<WorkWriteResult> {
  const pending: Array<{ item: WorkContinuationItem & { id: string }; notes: string }> = [];
  for (const item of rows) {
    if (!item.id) continue;
    const notes = nextNotes(item);
    if (!notes) continue;
    pending.push({ item: { ...item, id: item.id }, notes });
  }
  if (pending.length === 0) return { attempted: 0, updated: 0 };
  const updated = await input.prisma.$transaction(async (tx) => {
    let committed = 0;
    for (const { item, notes } of pending) {
      const { count } = await tx.scratchpadItem.updateMany({
        where: {
          id: item.id,
          spaceId: input.spaceId,
          botId: input.botId,
          memberUserId: input.memberUserId,
          status: item.status,
          notes: item.notes ?? "",
          ...(item.updatedAt !== undefined ? { updatedAt: item.updatedAt } : {}),
        },
        data: { notes },
      });
      if (count > 0) committed += count;
    }
    return committed;
  });
  if (updated > 0) signalScratchpadChange(input.events, input.spaceId);
  return { attempted: pending.length, updated };
}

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
        select: { id: true, status: true, notes: true, updatedAt: true },
      }),
    noteSpent: (rows) =>
      updateScopedWorkNotes(input, rows, (item) =>
        bumpWorkSpent(item.notes ?? "", input.threadId, MAX_WORK_CONTINUATIONS_PER_ITEM),
      ),
    noteStopped: (rows, stopReason) =>
      updateScopedWorkNotes(input, rows, (item) =>
        markWorkStopped(item.notes ?? "", input.threadId, stopReason),
      ),
  });
}
