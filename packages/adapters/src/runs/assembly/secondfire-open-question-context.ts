import { isApprovalAskBlock, isSecretAskBlock, redactSecrets } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { privateWaitingInputBlocker, readMessageBlocks } from "@secondfire/db";
import { participatesInSingleTurnChat } from "../lifecycle/secondfire-single-turn.js";
import type { OpenWaitingQuestion } from "./secondfire-open-question-context.prompt.js";
import { openWaitingQuestionsPrompt } from "./secondfire-open-question-context.prompt.js";

const MAX_OPEN_WAITING_RUNS = 5;

// Read this with the thread. Only look up the cards when another turn is waiting.
export function waitingQuestionCount({ userId, botId }: { userId: string; botId: string }) {
  return { select: { runs: { where: { userId, botId, status: "waiting_input" as const } } } };
}

/**
 * Loads unanswered question/approval cards from other paused `waiting_input` runs of the same bot
 * and user in a private chat so a newly started turn (for example after `CHAT_WAIT_MS` elapsed)
 * knows what is already awaiting the user and avoids repeating the question or related action.
 */
export async function loadOpenWaitingQuestionsNote(
  prisma: PrismaClient,
  run: {
    id: string;
    botId: string;
    userId: string;
    trigger: string;
    routine?: { inChat: boolean } | null;
  },
  thread: {
    id: string;
    groupId: string | null;
    helperBotId?: string | null;
    externalConversationId?: string | null;
    botId?: string | null;
    memberBotId?: string | null;
    _count?: { runs: number };
  },
  secrets: readonly string[] = [],
): Promise<string | undefined> {
  if (!participatesInSingleTurnChat(run)) return undefined;
  const isPrivate =
    thread.groupId === null &&
    (thread.helperBotId ?? null) === null &&
    (thread.externalConversationId ?? null) === null &&
    (thread.botId === run.botId || thread.memberBotId === run.botId);
  if (!isPrivate || thread._count?.runs === 0) return undefined;

  const waitingRuns = await prisma.run.findMany({
    where: {
      id: { not: run.id },
      threadId: thread.id,
      ...privateWaitingInputBlocker(run.botId, run.userId),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: MAX_OPEN_WAITING_RUNS,
    select: { id: true },
  });
  if (waitingRuns.length === 0) return undefined;

  const messages = await prisma.message.findMany({
    where: {
      threadId: thread.id,
      botId: run.botId,
      role: "bot",
      runId: { in: waitingRuns.map((item) => item.id) },
    },
    orderBy: { seq: "desc" },
    select: { id: true, blocks: true },
  });

  const questions: OpenWaitingQuestion[] = [];
  for (const message of messages) {
    const { blocks, intact } = readMessageBlocks(message);
    if (!intact) continue;
    for (const block of blocks) {
      if (block.kind !== "ask" || block.status === "answered") continue;
      const kind = isApprovalAskBlock(block)
        ? "approval"
        : isSecretAskBlock(block)
          ? "secret"
          : "question";
      const text = redactSecrets(block.text, secrets);
      const detail = block.detail ? redactSecrets(block.detail, secrets) : undefined;
      questions.push({ kind, text, ...(detail ? { detail } : {}) });
    }
  }
  return openWaitingQuestionsPrompt(questions);
}
