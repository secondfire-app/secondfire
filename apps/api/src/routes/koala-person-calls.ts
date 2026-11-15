import { listPersonCalls, unreadPersonCalls } from "@rakazo/db";
import type { RouterContext } from "./context.js";

export function personCallsRoutes({ authed, deps }: RouterContext) {
  return {
    personCalls: {
      list: authed.personCalls.list.handler(({ context, input }) =>
        listPersonCalls(deps.prisma, context.actor, input.threadId, input.messageIds),
      ),
      unread: authed.personCalls.unread.handler(({ context, input }) =>
        unreadPersonCalls(deps.prisma, context.actor, input?.target),
      ),
    },
  };
}
