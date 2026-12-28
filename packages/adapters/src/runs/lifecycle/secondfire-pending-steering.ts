import type { JobPublisher, JobTransaction } from "@secondfire/adapter-kit";
import { pendingSteeringReleaseJob } from "@secondfire/adapter-kit";
import type { Prisma, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  createPendingSteeringRun,
  privateBotThreadFor,
  privateWaitingInputBlocker,
  THREAD_LOCK_TRANSACTION_OPTIONS,
  withTransactionRetry,
} from "@secondfire/db";
import { wakeRun } from "../wakeups/wake-run.js";
import { CHAT_WAIT_MS } from "./chat-wait.js";

interface PendingSteeringScope {
  spaceId: string;
  threadId: string;
  botId: string;
}

/**
 * Inside a `pauseRunForInput` transaction, schedules a durable keyed wake (`steering.release`)
 * when unclaimed steering exists in a private bot chat, so held messages never wait forever if
 * the open question goes unanswered.
 */
export function scheduleHeldPendingSteering(
  jobs: Pick<JobPublisher, "enqueueIn">,
  scope: PendingSteeringScope,
): (tx: JobTransaction & Prisma.TransactionClient) => Promise<void> {
  return async (tx) => {
    if (!tx.steeringMessage?.findFirst) return;
    const held = await tx.steeringMessage.findFirst({
      where: {
        botId: scope.botId,
        runId: null,
        message: { threadId: scope.threadId, thread: privateBotThreadFor(scope.botId) },
      },
      select: { id: true },
    });
    if (!held) return;
    await jobs.enqueueIn(
      tx,
      pendingSteeringReleaseJob(
        { spaceId: scope.spaceId, threadId: scope.threadId, botId: scope.botId },
        new Date(Date.now() + CHAT_WAIT_MS),
      ),
    );
  };
}

/**
 * Atomically releases due unclaimed steering under the thread lock so concurrent wakes, periodic
 * reconciliation, and human answers can never create duplicate continuations, lose messages, or
 * reorder them. Optionally reschedules one bounded wake if a fresher `waiting_input` still holds.
 */
export async function releaseDuePendingSteering(
  deps: {
    prisma: PrismaClient;
    jobs: Pick<JobPublisher, "enqueue">;
    events?: Pick<ThreadEvents, "publishSpaceChange">;
  },
  scope: PendingSteeringScope,
  options: { reschedule?: boolean } = {},
): Promise<string | null> {
  const result = await withTransactionRetry(() =>
    deps.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM threads WHERE id = ${scope.threadId} FOR UPDATE`;
      const continuationRunId = await createPendingSteeringRun(tx, scope);
      if (continuationRunId) return { continuationRunId, rescheduleAt: null as Date | null };
      if (!options.reschedule)
        return { continuationRunId: null, rescheduleAt: null as Date | null };
      const stillPending = await tx.steeringMessage.findFirst({
        where: { botId: scope.botId, runId: null, message: { threadId: scope.threadId } },
        select: { userId: true },
      });
      if (!stillPending) return { continuationRunId: null, rescheduleAt: null as Date | null };
      const now = new Date();
      const freshWait = await tx.run.findFirst({
        where: {
          threadId: scope.threadId,
          ...privateWaitingInputBlocker(scope.botId, stillPending.userId, {
            since: new Date(now.getTime() - CHAT_WAIT_MS),
          }),
        },
        orderBy: { updatedAt: "desc" },
        select: { updatedAt: true },
      });
      return {
        continuationRunId: null,
        rescheduleAt: freshWait ? new Date(freshWait.updatedAt.getTime() + CHAT_WAIT_MS) : null,
      };
    }, THREAD_LOCK_TRANSACTION_OPTIONS),
  );
  if (result.continuationRunId) {
    await wakeRun(deps.jobs, result.continuationRunId);
    await deps.events?.publishSpaceChange?.(scope.spaceId, "runs");
    return result.continuationRunId;
  }
  if (result.rescheduleAt) {
    await deps.jobs.enqueue(pendingSteeringReleaseJob(scope, result.rescheduleAt));
  }
  return null;
}

/**
 * Lightweight periodic backup for held unclaimed steering (covers server restarts, lost jobs, and
 * rows already waiting on deploy). Reads only `steering_messages` with `runId IS NULL` via the
 * existing `steering_messages_runId_idx` index, bounded to `batchSize` distinct `(botId, userId)`
 * entries.
 */
export async function reconcilePendingSteering(
  deps: {
    prisma: PrismaClient;
    jobs: Pick<JobPublisher, "enqueue">;
    events?: Pick<ThreadEvents, "publishSpaceChange">;
  },
  batchSize: number,
): Promise<void> {
  if (!deps.prisma.steeringMessage?.findMany) return;
  const rows = await deps.prisma.steeringMessage.findMany({
    where: { runId: null },
    distinct: ["botId", "userId"],
    orderBy: [{ botId: "asc" }, { userId: "asc" }, { createdAt: "asc" }],
    take: batchSize,
    select: {
      botId: true,
      message: { select: { threadId: true, thread: { select: { spaceId: true } } } },
    },
  });
  const seen = new Set<string>();
  for (const row of rows) {
    const threadId = row.message?.threadId;
    const spaceId = row.message?.thread?.spaceId;
    if (!threadId || !spaceId) continue;
    const key = `${threadId}:${row.botId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await releaseDuePendingSteering(deps, { spaceId, threadId, botId: row.botId });
  }
}
