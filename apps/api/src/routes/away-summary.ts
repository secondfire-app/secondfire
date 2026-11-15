import { ORPCError } from "@orpc/server";
import { acknowledgeAwaySummary } from "@rakazo/db";
import { getAwaySummary } from "../away-summary.js";
import type { RouterContext } from "./context.js";
import { asTenant } from "./context.js";

/** Personal read state is available only through a human's authenticated session. */
export function awaySummaryRoutes({ deps, os }: RouterContext) {
  const person = os.use(async ({ context, next }) => {
    if (!context.actor || !context.sessionId) throw new ORPCError("UNAUTHORIZED");
    const actor = context.actor;
    return asTenant(actor, async () => {
      const member = await deps.prisma.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
        select: { userId: true },
      });
      if (!member) throw new ORPCError("FORBIDDEN");
      return next({ context: { ...context, actor } });
    });
  });
  return {
    awaySummary: {
      get: person.awaySummary.get.handler(({ context }) =>
        getAwaySummary(deps.prisma, context.actor),
      ),
      acknowledge: person.awaySummary.acknowledge.handler(async ({ context, input }) => {
        const now = new Date();
        await acknowledgeAwaySummary(deps.prisma, context.actor, new Date(input.asOf), now);
        return getAwaySummary(deps.prisma, context.actor, now);
      }),
    },
  };
}
