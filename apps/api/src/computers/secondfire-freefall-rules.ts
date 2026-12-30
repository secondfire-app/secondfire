import { ClientError, isFreefallEnabled } from "@secondfire/core";
import {
  accountPreferencesChangesScope,
  browserWorkList,
  listFreefallAllowRules,
  pilotLogins,
  removeFreefallAllowRule,
  removePilotLogin,
  revokeBrowserWork,
  stopTemporaryGrant,
  temporaryGrants,
} from "@secondfire/db";
import type { RouterContext } from "../routes/context.js";

export function secondfireFreefallRuleRoutes({ authed, deps }: RouterContext) {
  return {
    list: authed.freefallRules.list.handler(async ({ context, input }) => {
      if (!isFreefallEnabled() && !input?.includeBrowserWork) return [];
      const scope = {
        spaceId: context.actor.spaceId,
        userId: context.actor.userId,
        botId: input?.botId,
      };
      // SECONDFIRE: browser-work
      const work =
        input?.includeBrowserWork && input.includeTemporary
          ? await browserWorkList(deps.prisma, scope)
          : [];
      if (!isFreefallEnabled()) return work;
      const saved = await listFreefallAllowRules(deps.prisma, scope);
      return input?.includeTemporary
        ? [
            ...work,
            ...(await temporaryGrants(deps.prisma, scope)),
            ...(await pilotLogins(deps.prisma, scope)),
            ...saved,
          ]
        : saved;
    }),
    remove: authed.freefallRules.remove.handler(async ({ context, input }) => {
      // Nobody is told that a permission is gone when none went: another one may stand in its place. The message is a
      // code, so each app shows its own words for a removal that failed, and reads the list again.
      const none = () => new ClientError("NOT_FOUND", "SECONDFIRE_PERMISSION_NOT_FOUND");
      const { spaceId, userId } = context.actor;
      const { botId, actionKind, site, grantId } = input;
      const scope = { spaceId, userId, botId };
      // SECONDFIRE: browser-work
      const work =
        grantId &&
        actionKind === "browser_act" &&
        (await revokeBrowserWork(deps.prisma, scope, grantId));
      if (!work && !isFreefallEnabled()) throw none();
      const gone =
        work ||
        (grantId
          ? (await stopTemporaryGrant(deps.prisma, scope, grantId)) +
            (await removePilotLogin(deps.prisma, scope, grantId))
          : await removeFreefallAllowRule(deps.prisma, { ...scope, actionKind, site }));
      if (!gone) throw none();
      await deps.events.publishSpaceChange?.(accountPreferencesChangesScope(userId), "preferences");
      return { ok: true as const };
    }),
  };
}
