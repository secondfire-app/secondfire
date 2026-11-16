import { ORPCError } from "@orpc/server";
import {
  GUEST_ROLE,
  koalaFilterBotFacet,
  listMemoryReceipts,
  memoryReceiptOrigin,
  normalizeMemoryReceiptPath,
  visibleMemoryReceiptThreads,
} from "@rakazo/db";
import { koalaRequireMemoryPath } from "../koala-access-memory.js";
import type { RouterContext } from "./context.js";
import { asTenant } from "./context.js";

export function memoryReceiptsRoutes({ deps, os }: RouterContext) {
  const memory = os.use(async ({ context, next }) => {
    const config = deps.env.memorySheets;
    if (!config) throw new ORPCError("NOT_FOUND");
    const actor = context.actor;
    if (!actor || !context.sessionId) throw new ORPCError("UNAUTHORIZED");
    if (actor.spaceId !== config.spaceId) throw new ORPCError("FORBIDDEN");
    return asTenant(actor, async () => {
      const member = await deps.prisma.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
        select: { role: true, member: { select: { role: true } } },
      });
      if (!member || member.role === GUEST_ROLE || member.member.role === GUEST_ROLE)
        throw new ORPCError("FORBIDDEN");
      return next({ context: { ...context, actor } });
    });
  });
  return {
    memoryReceipts: {
      list: memory.memoryReceipts.list.handler(async ({ context, input }) => {
        const path = normalizeMemoryReceiptPath(input.path);
        if (!path) throw new ORPCError("BAD_REQUEST");
        await koalaRequireMemoryPath(deps.prisma, context.actor, path);
        const rows = await koalaFilterBotFacet(
          deps.prisma,
          context.actor,
          await listMemoryReceipts(deps.prisma, context.actor.spaceId, path),
          "memory",
        );
        const visible = await visibleMemoryReceiptThreads(deps.prisma, context.actor.spaceId, [
          ...new Set(rows.flatMap((row) => (row.sourceThreadId ? [row.sourceThreadId] : []))),
        ]);
        return {
          receipts: rows.map((row) => ({
            id: row.id,
            botId: row.botId,
            botName: row.botName,
            userName: row.userName,
            sourceAuthorName: row.sourceAuthorName,
            toolName: row.toolName,
            startedByPerson: row.startedByPerson,
            originType: memoryReceiptOrigin(row.originType, row.startedByPerson),
            routineName: row.routineName,
            createdAt: row.createdAt.toISOString(),
            sourceThreadId:
              row.sourceThreadId && visible.has(row.sourceThreadId) ? row.sourceThreadId : null,
            sourceMessageId:
              row.sourceThreadId && visible.has(row.sourceThreadId) ? row.sourceMessageId : null,
          })),
        };
      }),
    },
  };
}
