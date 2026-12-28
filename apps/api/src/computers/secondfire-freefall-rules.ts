import { isFreefallEnabled } from "@secondfire/core";
import {
  accountPreferencesChangesScope,
  listFreefallAllowRules,
  pilotLogins,
  removeFreefallAllowRule,
  removePilotLogin,
  stopTemporaryGrant,
  temporaryGrants,
} from "@secondfire/db";
import type { RouterContext } from "../routes/context.js";

export function secondfireFreefallRuleRoutes({ authed, deps }: RouterContext) {
  return {
    list: authed.freefallRules.list.handler(async ({ context, input }) => {
      if (!isFreefallEnabled()) return [];
      const scope = {
        spaceId: context.actor.spaceId,
        userId: context.actor.userId,
        botId: input?.botId,
      };
      const saved = await listFreefallAllowRules(deps.prisma, scope);
      return input?.includeTemporary
        ? [
            ...(await temporaryGrants(deps.prisma, scope)),
            ...(await pilotLogins(deps.prisma, scope)),
            ...saved,
          ]
        : saved;
    }),
    remove: authed.freefallRules.remove.handler(async ({ context, input }) => {
      if (isFreefallEnabled()) {
        const { spaceId, userId } = context.actor;
        const scope = { spaceId, userId, botId: input.botId };
        if (input.grantId) {
          await stopTemporaryGrant(deps.prisma, scope, input.grantId);
          await removePilotLogin(deps.prisma, scope, input.grantId);
        } else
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
