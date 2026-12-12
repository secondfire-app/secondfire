import { AsyncLocalStorage } from "node:async_hooks";
import { CHAT_QUEUE_GONE_ERROR_CODE, QUESTION_WAITING_ERROR_CODE } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import { PENDING_ASK_SCAN, pendingAskIn } from "@rakazo/db";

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

/** The cards a send from the server's queue delivers, each with the nonce it was claimed with. */
type QueuedCards = { threadId: string; cards: readonly { id: string; nonce: string }[] };
const queuedCards = new AsyncLocalStorage<QueuedCards>();

/** Runs a send that delivers these queued cards: the message is stored only together with their removal. */
export function sendQueuedCards<T>(cards: QueuedCards, send: () => Promise<T>) {
  return queuedCards.run(cards, send);
}

/**
 * Removes the queued cards a send delivers, in the transaction that stores its message, after the
 * thread's lock: a chat cleared, or a card deleted or edited, since the claim refuses the send, and
 * a message stored never leaves its cards behind to go again.
 */
async function takeQueuedCards(
  tx: Prisma.TransactionClient,
  threadId: string,
  actor: { userId: string },
) {
  const sending = queuedCards.getStore();
  if (!sending) return;
  if (sending.threadId !== threadId) throw new QueuedCardGoneError();
  const taken = await tx.$executeRaw`
    DELETE FROM koala_chat_send_queue AS q
    USING unnest(
      ${sending.cards.map((card) => card.id)}::uuid[],
      ${sending.cards.map((card) => card.nonce)}::text[]
    ) AS sent(id, nonce)
    WHERE q.id = sent.id AND q.client_nonce = sent.nonce
      AND q.thread_id = ${threadId} AND q.user_id = ${actor.userId}`;
  if (taken !== sending.cards.length) throw new QueuedCardGoneError();
}

/**
 * A queued message answers only a question that was on its sender's screen when it left. Any other
 * question waiting on the sender among `runs`, the ones this send would reach, refuses it, even one
 * that reached the server before the screen: nothing is saved, the question stays on its card and
 * the row says "Not sent". A computer waiting for the sender to take over refuses it too, since a
 * message would hand the computer back. A send that is not from the queue goes as before. A send
 * from the server's queue also takes its cards out of the queue here (see `takeQueuedCards`).
 */
export async function assertQueuedSendSawQuestions(
  tx: Prisma.TransactionClient,
  threadId: string,
  input: { queued?: { questionsOnScreen: string[] } },
  runs: readonly { id: string; status: string; userId: string }[],
  actor: { userId: string },
) {
  await takeQueuedCards(tx, threadId, actor);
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
