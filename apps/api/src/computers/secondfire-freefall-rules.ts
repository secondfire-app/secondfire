import { isFreefallEnabled } from "@rakazo/core";
import {
  accountPreferencesChangesScope,
  listFreefallAllowRules,
  removeFreefallAllowRule,
} from "@rakazo/db";
import type { RouterContext } from "../routes/context.js";

export function secondfireFreefallRuleRoutes({ authed, deps }: RouterContext) {
  return {
    list: authed.freefallRules.list.handler(({ context, input }) =>
      isFreefallEnabled()
        ? listFreefallAllowRules(deps.prisma, {
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            botId: input?.botId,
          })
        : [],
    ),
    remove: authed.freefallRules.remove.handler(async ({ context, input }) => {
      if (isFreefallEnabled()) {
        await removeFreefallAllowRule(deps.prisma, {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          botId: input.botId,
          actionKind: input.actionKind,
          site: input.site,
        });
        await deps.events.publishSpaceChange?.(
          accountPreferencesChangesScope(context.actor.userId),
          "preferences",
        );
      }
      return { ok: true as const };
    }),
  };
}
