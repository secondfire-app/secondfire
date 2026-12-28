import { AsyncLocalStorage } from "node:async_hooks";
import { isStopMessage } from "@secondfire/adapters";
import { CHAT_QUEUE_GONE_ERROR_CODE, QUESTION_WAITING_ERROR_CODE } from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import type { Prisma, PrismaClient } from "@secondfire/db";
import { PENDING_ASK_SCAN, pendingAskIn } from "@secondfire/db";
import { programWorkNoncePrefix } from "@secondfire/secondfire/program-keys";

export class QuestionWaitingError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "The bot just asked you something. Answer it, then send the queued message.",
      QUESTION_WAITING_ERROR_CODE,
    );
  }
}

export class QueuedCardGoneError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "This queued message was already sent, deleted or changed elsewhere.",
      CHAT_QUEUE_GONE_ERROR_CODE,
    );
  }
}

/**
 * A send from the server's queue: the cards it delivers, the token of the claim that took them,
 * and whether it clears a pause (Send all does).
 */
type QueuedSend = { threadId: string; claim: string; ids: readonly string[]; resume: boolean };
const queuedSend = new AsyncLocalStorage<QueuedSend>();

/** Runs a send that delivers these queued cards: the message is stored only together with their removal. */
export function sendQueuedCards<T>(cards: QueuedSend, send: () => Promise<T>) {
  return queuedSend.run(cards, send);
}

/** Clears a pause left by Stop or a failed turn: a turn that ends after this time pauses again. */
export async function markResumed(
  db: Prisma.TransactionClient | PrismaClient,
  actor: { userId: string; spaceId: string },
  threadId: string,
) {
  await db.$executeRaw`
    INSERT INTO secondfire_chat_send_queue_marks (thread_id, user_id, space_id)
    VALUES (${threadId}, ${actor.userId}, ${actor.spaceId})
    ON CONFLICT (thread_id, user_id) DO UPDATE SET resumed_at = statement_timestamp()`;
}

/**
 * What a person's message does to their queue, in the transaction that stores it, after the
 * thread's lock, so both happen or neither does.
 *
 * A send from the server's queue removes its cards, matched by the token of its own claim: a chat
 * cleared since, or a card deleted, edited or claimed again after a stale claim went back to
 * waiting, refuses the send. Any other message the person writes into the thread clears its
 * queue's pause, except Stop, which makes one. The mark's time comes before the end of the turn
 * the message starts, so that turn stopping or failing pauses the queue again.
 */
export async function settleQueuedSend(
  tx: Prisma.TransactionClient,
  threadId: string,
  actor: { userId: string; spaceId: string },
  input: { text?: string; artifactIds?: string[]; clientNonce?: string },
) {
  const sending = queuedSend.getStore();
  if (!sending) {
    // Work a program key started is not the person writing.
    if (isStopMessage(input) || input.clientNonce?.startsWith(programWorkNoncePrefix)) return;
    await tx.$executeRaw`
      INSERT INTO secondfire_chat_send_queue_marks (thread_id, user_id, space_id)
      SELECT ${threadId}, ${actor.userId}, ${actor.spaceId}
      WHERE EXISTS (SELECT 1 FROM secondfire_chat_send_queue
        WHERE thread_id = ${threadId} AND user_id = ${actor.userId})
      ON CONFLICT (thread_id, user_id) DO UPDATE SET resumed_at = statement_timestamp()`;
    return;
  }
  if (sending.threadId !== threadId) throw new QueuedCardGoneError();
  const taken = await tx.$executeRaw`
    DELETE FROM secondfire_chat_send_queue
    WHERE id = ANY(${sending.ids}::uuid[]) AND claim = ${sending.claim}::uuid
      AND state = 'sending' AND thread_id = ${threadId} AND user_id = ${actor.userId}`;
  if (taken !== sending.ids.length) throw new QueuedCardGoneError();
  if (sending.resume) await markResumed(tx, actor, threadId);
}

/**
 * A queued message answers only a question that was on its sender's screen when it left. Any other
 * question waiting on the sender among `runs`, the ones this send would reach, refuses it, even one
 * that reached the server before the screen: nothing is saved, the question stays on its card and
 * the row says "Not sent". A computer waiting for the sender to take over refuses it too, since a
 * message would hand the computer back. A send that is not from the queue goes as before. Every
 * send also settles the person's queue here (see `settleQueuedSend`).
 */
export async function assertQueuedSendSawQuestions(
  tx: Prisma.TransactionClient,
  threadId: string,
  input: {
    queued?: { questionsOnScreen: string[] };
    text?: string;
    artifactIds?: string[];
    clientNonce?: string;
  },
  runs: readonly { id: string; status: string; userId: string }[],
  actor: { userId: string; spaceId: string },
) {
  await settleQueuedSend(tx, threadId, actor, input);
  if (!input.queued) return;
  const seen = new Set(input.queued.questionsOnScreen);
  for (const run of runs) {
    if (run.userId !== actor.userId) continue;
    if (run.status === "waiting_takeover") throw new QuestionWaitingError();
    if (run.status !== "waiting_input") continue;
    if (!seen.size || !seen.has((await questionCard(tx, threadId, run.id)) ?? ""))
      throw new QuestionWaitingError();
  }
}

/** The bot message that holds the card a waiting run asks, as the answer path finds it. */
async function questionCard(tx: Prisma.TransactionClient, threadId: string, runId: string) {
  const messages = await tx.message.findMany({
    where: { threadId, runId, role: "bot" },
    orderBy: { seq: "desc" },
    take: PENDING_ASK_SCAN,
    select: { id: true, blocks: true },
  });
  return messages.find((message) => pendingAskIn(message))?.id;
}
