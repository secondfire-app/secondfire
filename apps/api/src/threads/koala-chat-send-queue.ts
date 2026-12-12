import { QUESTION_WAITING_ERROR_CODE } from "@rakazo/contracts";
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

/**
 * A queued message answers only a question that was on its sender's screen when it left. Any other
 * question waiting on the sender among `runs`, the ones this send would reach, refuses it, even one
 * that reached the server before the screen: nothing is saved, the question stays on its card and
 * the row says "Not sent". A computer waiting for the sender to take over refuses it too, since a
 * message would hand the computer back. A send that is not from the queue goes as before.
 */
export async function assertQueuedSendSawQuestions(
  tx: Prisma.TransactionClient,
  threadId: string,
  input: { queued?: { questionsOnScreen: string[] } },
  runs: readonly { id: string; status: string; userId: string }[],
  actor: { userId: string },
) {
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
