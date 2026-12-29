import { ORPCError } from "@orpc/server";
import { reviewedMail } from "@secondfire/adapters";
import type { Actor, HomeMail, HomeMailRequest } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { storedMessageBlocks } from "@secondfire/db";
import { pilotWorkspaceAppEnabled } from "@secondfire/secondfire/runtime";
import type { RouterContext } from "../routes/context.js";
import { dashboardVisibility } from "./dashboard.js";
import { canReadThreadBlocks } from "./thread-message-pages.js";

export function homeMail({ deps, authed }: RouterContext) {
  return authed.dashboard.homeMail.handler(({ context, input }) => {
    if (!pilotWorkspaceAppEnabled("dashboard")) throw new ORPCError("NOT_FOUND");
    return readHomeMail(deps.prisma, context.actor, input);
  });
}

/** Recheck visibility and the live wait before reading the proposal. No access by name or file ID. */
export async function readHomeMail(
  prisma: PrismaClient,
  actor: Actor,
  input: HomeMailRequest,
): Promise<HomeMail | null> {
  const { botId, threadId, messageId, blockIndex, runId, approvalEffectId, preview } = input;
  const { where } = await dashboardVisibility(prisma, actor);
  const message = await prisma.message.findFirst({
    where: {
      id: messageId,
      threadId,
      runId,
      role: "bot",
      thread: { ...where, groupId: null, OR: [{ botId }, { memberBotId: botId }] },
    },
    select: { id: true, blocks: true },
  });
  if (!message || !canReadThreadBlocks(message.blocks, actor.userId)) return null;
  const block = storedMessageBlocks(message)[blockIndex];
  if (
    block?.kind !== "ask" ||
    block.status !== "pending" ||
    block.dismissed ||
    block.expired ||
    block.approvalEffectId !== approvalEffectId ||
    block.detailFormat !== "text" ||
    !block.detail
  )
    return null;
  const { spaceId, userId } = actor;
  const effect = await prisma.externalEffect.findFirst({
    where: {
      id: approvalEffectId,
      runId,
      spaceId,
      status: "intended",
      run: { spaceId, userId, threadId, botId, status: "waiting_input" },
    },
    select: { request: true },
  });
  return effect ? reviewedMail(prisma, actor, botId, effect.request, block.detail, preview) : null;
}
