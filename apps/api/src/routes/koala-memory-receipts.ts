import { ORPCError } from "@orpc/server";
import type { MemoryReceipt } from "@rakazo/contracts";
import { GUEST_ROLE, IsolationError, normalizeMemoryReceiptPath } from "@rakazo/db";
import { resolveThreadTarget } from "../thread-target.js";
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
        const rows = await deps.prisma.memoryReceipt.findMany({
          where: { spaceId: context.actor.spaceId, path },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
        });
        const visible = new Set<string>();
        for (const id of new Set(
          rows.flatMap((row) => (row.sourceThreadId ? [row.sourceThreadId] : [])),
        )) {
          const thread = await deps.prisma.thread.findFirst({
            where: { id, spaceId: context.actor.spaceId },
            select: { botId: true, groupId: true },
          });
          if (!thread) continue;
          try {
            // Use exactly the same access path as threads.get/messages, including archived DMs.
            const target = await resolveThreadTarget(
              deps.prisma,
              context.actor,
              {
                botId: thread.botId ?? undefined,
                groupId: thread.groupId ?? undefined,
              },
              { includeArchived: true },
            );
            if (target.threadId === id) visible.add(id);
          } catch (error) {
            if (!(error instanceof IsolationError)) throw error;
          }
        }
        return {
          receipts: rows.map((row) => ({
            id: row.id,
            botName: row.botName,
            userName: row.userName,
            sourceAuthorName: row.sourceAuthorName,
            toolName: row.toolName,
            originType: row.originType as MemoryReceipt["originType"],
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
