import { koalaJohnnyEnable, requireKoalaCompanyManager } from "@rakazo/db";
import type { RouterContext } from "./context.js";

/** Koala fork, Johnny (20/11/2026): marking the company's support agent. */
export function koalaJohnnyRoutes({ authed, deps }: RouterContext) {
  return {
    koalaJohnny: {
      enable: authed.koalaJohnny.enable.handler(async ({ context, input }) => {
        await requireKoalaCompanyManager(deps.prisma, context.actor);
        await koalaJohnnyEnable(deps.prisma, context.actor, input.botId);
        return { ok: true as const };
      }),
    },
  };
}
