import type { Actor } from "@secondfire/contracts";
import { safeIsSpaceOwner, visibleBotWhere } from "../../bots/bot-access.js";
import { businessVisibleWhere } from "../../bots/business-chats.js";
import { memberVisibleWhere } from "../../bots/member-threads.js";
import type { Prisma, PrismaClient } from "../../database/client.js";

export async function dashboardVisibility(
  prisma: Pick<PrismaClient, "spaceMember">,
  actor: Pick<Actor, "userId" | "spaceId">,
) {
  const spaceOwner = await safeIsSpaceOwner(prisma, actor);
  const visibleBot = visibleBotWhere(actor.userId, spaceOwner);
  return {
    visibleBot,
    where: {
      spaceId: actor.spaceId,
      externalConversationId: null,
      sideChatOfMessageId: null,
      AND: [
        memberVisibleWhere(actor.userId),
        businessVisibleWhere(actor.userId),
        {
          OR: [
            { groupId: { not: null }, group: { archivedAt: null } },
            {
              memberUserId: null,
              bot: { archivedAt: null, conversationMode: { not: "private" }, AND: [visibleBot] },
            },
            {
              memberUserId: actor.userId,
              memberBot: { archivedAt: null, conversationMode: "private", AND: [visibleBot] },
            },
          ],
        },
      ],
    } satisfies Prisma.ThreadWhereInput,
  };
}

export function canReadThreadBlocks(blocks: unknown, viewerId: string | undefined) {
  if (!Array.isArray(blocks)) return true;
  return !blocks.some(
    (block) =>
      block?.kind === "app_connect" &&
      block.requestedByUserId &&
      block.requestedByUserId !== viewerId,
  );
}
