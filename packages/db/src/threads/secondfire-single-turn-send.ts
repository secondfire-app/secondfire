import type { MessageBlock } from "@rakazo/contracts";
import { runReadsThreadHistory } from "@rakazo/core";
import type { Prisma } from "../database/client.js";
import {
  attachmentOnlyAnswerText,
  privateWaitingInputBlocker,
} from "../runs/secondfire-single-turn.js";
import {
  answerWaitingRunWithTextInTransaction,
  retireWaitingQuestionInTransaction,
} from "./thread-ask.js";

/**
 * Shared private-chat question settlement used by both app sends (`sendThreadMessage`) and
 * direct-line/voice sends (`sendUserMessage`). For the same user's waiting_input runs, answers
 * and resumes an eligible text question; otherwise closes a superseded question card and cancels
 * its stale run. Never answers, grants, or retires an approval or secret card, and never acts on
 * another user's run.
 */
export async function settlePrivateWaitingQuestionsInTransaction<
  T extends { id: string; status: string; userId: string },
>(
  tx: Prisma.TransactionClient,
  input: {
    spaceId: string;
    threadId: string;
    botId: string;
    answeredByUserId: string;
    answer: string;
    beforeMessageSeq: number;
    answerMessageId: string;
    replyToMessageId?: string;
    targetedRunId?: string;
    waitingRuns: readonly T[];
  },
): Promise<T[]> {
  const answered: T[] = [];
  for (const run of input.waitingRuns) {
    if (run.status !== "waiting_input" || run.userId !== input.answeredByUserId) continue;
    if (input.targetedRunId && run.id !== input.targetedRunId) continue;
    const answerInput = {
      spaceId: input.spaceId,
      threadId: input.threadId,
      runId: run.id,
      answeredByUserId: input.answeredByUserId,
      answer: input.answer,
      beforeMessageSeq: input.beforeMessageSeq,
      ...(input.replyToMessageId ? { replyToMessageId: input.replyToMessageId } : {}),
      answerMessageId: input.answerMessageId,
    };
    if (await answerWaitingRunWithTextInTransaction(tx, answerInput)) {
      answered.push({ ...run, status: "queued" });
    } else {
      await retireWaitingQuestionInTransaction(tx, { ...answerInput, botId: input.botId });
    }
  }
  return answered;
}

function textFromMessageBlocks(blocks: readonly MessageBlock[]): string | undefined {
  const text = blocks
    .flatMap((block) => (block.kind === "text" ? [block.text] : []))
    .join("\n")
    .trim();
  return text || undefined;
}

/**
 * Direct-line (`messaging`) and live-voice (`user`) entry point in `sendUserMessage`: applies the
 * same private-chat waiting-question rules as the app composer without touching group channels,
 * webhooks, team chats, other users' questions, or pending approvals/secrets.
 */
export async function settlePrivateWaitingRunInSendUserMessage(
  tx: Prisma.TransactionClient,
  input: {
    spaceId: string;
    threadId: string;
    botId: string;
    userId: string;
    authorUserId?: string;
    blocks: MessageBlock[];
    prompt: string;
    trigger: string;
    createRun?: boolean;
    allowParallelRun?: boolean;
  },
  message: { id: string; seq: number },
  fromGroup: boolean,
): Promise<{ id: string; taskId: string } | null> {
  if (input.createRun === false || input.allowParallelRun || fromGroup) return null;
  if (input.trigger !== "user" && input.trigger !== "messaging") return null;
  if (!input.authorUserId || input.authorUserId !== input.userId) return null;

  const waitingRuns = await tx.run.findMany({
    where: {
      threadId: input.threadId,
      ...privateWaitingInputBlocker(input.botId, input.userId),
    },
    select: { id: true, taskId: true, status: true, trigger: true, userId: true },
  });
  const ownWaiting = waitingRuns.filter(
    (run) => run.status === "waiting_input" && run.userId === input.userId,
  );
  if (ownWaiting.length === 0) return null;

  const answer = attachmentOnlyAnswerText(
    textFromMessageBlocks(input.blocks) ?? input.prompt,
    input.blocks,
  );
  const answered = await settlePrivateWaitingQuestionsInTransaction(tx, {
    spaceId: input.spaceId,
    threadId: input.threadId,
    botId: input.botId,
    answeredByUserId: input.userId,
    answer,
    beforeMessageSeq: message.seq,
    answerMessageId: message.id,
    waitingRuns: ownWaiting,
  });
  const primary = answered[0];
  if (!primary) return null;

  await tx.message.update({ where: { id: message.id }, data: { runId: primary.id } });
  const hasAttachments = input.blocks.some(
    (block) => block.kind === "image" || block.kind === "file",
  );
  if (hasAttachments && !runReadsThreadHistory(primary.trigger)) {
    await tx.steeringMessage.create({
      data: {
        messageId: message.id,
        botId: input.botId,
        userId: input.userId,
        runId: primary.id,
        ...(input.trigger === "messaging" ? { originTrigger: "messaging" } : {}),
      },
    });
  }
  return { id: primary.id, taskId: primary.taskId };
}
