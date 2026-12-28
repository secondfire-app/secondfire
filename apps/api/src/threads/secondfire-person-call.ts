import type {
  Actor,
  MessageAuthor,
  MessageBlock,
  ReplyPreview,
  ReplyQuote,
} from "@secondfire/contracts";
import type { createThreadMessageInTransaction, Prisma, ThreadEvents } from "@secondfire/db";
import { appendEventInTransaction, touchGroupUpdatedAt } from "@secondfire/db";
import type { ThreadTarget } from "./thread-target.js";

export async function keepPersonCall(
  tx: Prisma.TransactionClient,
  actor: Actor,
  target: ThreadTarget,
  message: Awaited<ReturnType<typeof createThreadMessageInTransaction>>,
  blocks: MessageBlock[],
  routineRuns: Array<{ id: string; status: string }>,
  details: {
    author?: MessageAuthor;
    callId?: string;
    replyToMessageId?: string;
    replyQuote?: string;
    replyQuotes?: ReplyQuote[];
    replyPreview?: ReplyPreview | null;
  },
) {
  if (target.kind === "group") await touchGroupUpdatedAt(tx, target.groupId);
  const event = await appendEventInTransaction(tx, {
    spaceId: actor.spaceId,
    threadId: target.threadId,
    botId: target.kind === "bot" ? target.botId : target.groupId,
    type: "thread.message.created",
    payload: {
      messageId: message.id,
      seq: message.seq,
      role: "user",
      blocks,
      ...details,
      runIds: [],
      personCallOnly: true,
    },
  });
  return { message, runs: [], routineRuns, eventSeq: event.seq };
}

export function personCallResult(message: { seq: number }) {
  return { seq: message.seq, taskId: "", runId: "", runIds: [], personCallOnly: true as const };
}

export async function replayPersonCall(
  events: ThreadEvents,
  threadId: string,
  message: { seq: number },
  receipt: { payload: Prisma.JsonValue; seq: number } | null,
) {
  const payload = receipt?.payload;
  if (
    !receipt ||
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    payload.personCallOnly !== true
  )
    return null;
  await events.notify(threadId, receipt.seq);
  return personCallResult(message);
}
