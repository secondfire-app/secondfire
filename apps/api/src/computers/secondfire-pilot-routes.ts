import { switchPilot } from "@rakazo/adapters";
import { readChatPilot, readPilot } from "@rakazo/db";
import type { RouterContext } from "../routes/context.js";
import { resolveThreadTarget } from "../threads/thread-target.js";
import { secondfireFreefallRuleRoutes } from "./secondfire-freefall-rules.js";

export function secondfireComputerRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  return {
    freefallRules: secondfireFreefallRuleRoutes(ctx),
    pilot: {
      get: authed.pilot.get.handler(({ context, input }) =>
        readPilot(deps.prisma, context.actor, input.botId),
      ),
      chat: authed.pilot.chat.handler(async ({ context, input }) => {
        const target = await resolveThreadTarget(deps.prisma, context.actor, input);
        return readChatPilot(deps.prisma, {
          spaceId: context.actor.spaceId,
          threadId: target.threadId,
          botIds: target.kind === "bot" ? [target.botId] : target.memberBotIds,
        });
      }),
      set: authed.pilot.set.handler(({ context, input }) =>
        switchPilot(deps, context.actor, input.botId, input.on),
      ),
    },
  };
}
