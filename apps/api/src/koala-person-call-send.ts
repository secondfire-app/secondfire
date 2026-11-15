import type { Actor, MessageAuthor, ReplyPreview } from "@rakazo/contracts";
import { callIdFromClientNonce } from "@rakazo/core";
import type { createThreadMessageInTransaction, Prisma } from "@rakazo/db";
import { appendEventInTransaction, touchGroupUpdatedAt } from "@rakazo/db";

export function personCallReceipt(message: { seq: number }, marker: unknown) {
  if (
    !marker ||
    typeof marker !== "object" ||
    !("personCallOnly" in marker) ||
    marker.personCallOnly !== true
  )
    return null;
  return {
    personCallOnly: true as const,
    taskId: "" as const,
    runId: "" as const,
    seq: message.seq,
    runIds: [] as [],
  };
}

/** A group-only event has no agent or run; the thread id is the existing neutral group event identity. */
export async function commitPersonCallOnly(
  tx: Prisma.TransactionClient,
  actor: Actor,
  target: { groupId: string; threadId: string },
  message: Awaited<ReturnType<typeof createThreadMessageInTransaction>>,
  payload: { author?: MessageAuthor; replyPreview?: ReplyPreview | null },
) {
  await touchGroupUpdatedAt(tx, target.groupId);
  const event = await appendEventInTransaction(tx, {
    spaceId: actor.spaceId,
    threadId: target.threadId,
    botId: target.threadId,
    type: "thread.message.created",
    payload: {
      ...payload,
      blocks: message.blocks,
      callId: callIdFromClientNonce(message.clientNonce),
      replyToMessageId: message.replyToMessageId ?? undefined,
      replyQuote: message.replyQuote ?? undefined,
      messageId: message.id,
      seq: message.seq,
      role: "user",
      runIds: [],
      personCallOnly: true,
    },
  });
  return {
    message,
    runs: [] as Array<{
      id: string;
      taskId: string;
      botId: string;
      userId: string;
      status: string;
    }>,
    routineRuns: [],
    eventSeq: event.seq,
    personCallOnly: true as const,
  };
}
