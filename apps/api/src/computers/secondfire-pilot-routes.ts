import { readPilot, setPilot } from "@rakazo/db";
import type { RouterContext } from "../routes/context.js";
import { secondfireFreefallRuleRoutes } from "./secondfire-freefall-rules.js";

export function secondfireComputerRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  return {
    freefallRules: secondfireFreefallRuleRoutes(ctx),
    pilot: {
      get: authed.pilot.get.handler(({ context, input }) =>
        readPilot(deps.prisma, context.actor, input.botId),
      ),
      set: authed.pilot.set.handler(({ context, input }) =>
        setPilot(deps.prisma, context.actor, input.botId, input.on),
      ),
    },
  };
}
