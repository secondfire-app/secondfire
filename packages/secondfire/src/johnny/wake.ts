import type { Prisma, PrismaClient } from "@secondfire/db";
import { runAsTenant, spaceTakesWork } from "@secondfire/db";
import { companyModelIds } from "../model-grants.js";
import { chatReadable } from "./cases.js";
import { johnnyEnabled, johnnyReviewer } from "./protocol.js";

export async function stageJohnnyTurn(
  tx: Prisma.TransactionClient,
  prisma: PrismaClient,
  input: { spaceId: string; threadId: string; text: string; messageId: string; botId?: string },
) {
  if (!(await spaceTakesWork(tx, input.spaceId))) return;
  const thread = await tx.thread.findFirst({
    where: { id: input.threadId, spaceId: input.spaceId },
    select: { botId: true, groupId: true },
  });
  const botId = input.botId ?? thread?.botId;
  if (!thread || !botId || (thread.botId !== botId && !thread.groupId)) return;
  if (
    thread.groupId &&
    !(await tx.chatGroupMember.findUnique({
      where: { groupId_botId: { groupId: thread.groupId, botId } },
      select: { id: true },
    }))
  )
    return;
  const bot = await tx.bot.findFirst({
    where: { id: botId, spaceId: input.spaceId, archivedAt: null },
    select: { userId: true, modelId: true, modelProvider: true, thinkingLevel: true },
  });
  if (!bot?.userId || bot.userId === johnnyReviewer()) return;
  const owner = { userId: bot.userId, spaceId: input.spaceId };
  const chat = { kind: "native" as const, id: input.threadId };
  // The model grant cannot give its holder access to the case's thread.
  if (!(await runAsTenant(owner, () => chatReadable(prisma, chat)))) return;
  const granted = await companyModelIds(prisma, owner, botId);
  const preferred = bot.modelProvider === "local" ? bot.modelId : process.env.PI_DEFAULT_MODEL;
  const modelId = preferred && granted.has(preferred) ? preferred : [...granted].sort()[0];
  if (!modelId) return;
  const task = await tx.task.create({
    data: { ...owner, botId, threadId: chat.id, prompt: input.text, status: "queued" },
  });
  const run = await tx.run.create({
    data: {
      ...owner,
      botId,
      threadId: chat.id,
      taskId: task.id,
      status: "queued",
      trigger: "user",
      modelProvider: "local",
      modelId,
      thinkingLevel: modelId === bot.modelId ? bot.thinkingLevel : undefined,
      modelPinned: true,
      sourceMessageId: input.messageId,
    },
  });
  await tx.message.update({ where: { id: input.messageId }, data: { runId: run.id } });
  return run.id;
}

export async function johnnyTurnAuthor(
  prisma: PrismaClient,
  threadId: string,
  sourceMessageId: string | null | undefined,
) {
  const author = johnnyEnabled() ? johnnyReviewer() : undefined;
  if (!sourceMessageId || !author) return;
  const message = await prisma.message.findFirst({
    where: { id: sourceMessageId, threadId, role: "user", authorUserId: author },
    select: { id: true },
  });
  return message ? author : undefined;
}
