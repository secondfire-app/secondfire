import { ClientError } from "@secondfire/core";
import { readComputerDefault, saveComputerDefault } from "@secondfire/db";
import type { RouterContext } from "../routes/context.js";

export function secondfireComputerDefaultRoutes({ authed, deps }: RouterContext) {
  return {
    get: authed.computerDefaults.get.handler(({ context, input }) =>
      deps.env.computerSettingsEnabled
        ? readComputerDefault(deps.prisma, context.actor, input.scope)
        : null,
    ),
    set: authed.computerDefaults.set.handler(async ({ context, input }) => {
      if (!deps.env.computerSettingsEnabled)
        throw new ClientError("FORBIDDEN", "Computer defaults are disabled");
      const { actor } = context;
      const { setting, organizationId, changed } = await saveComputerDefault(
        deps.prisma,
        actor,
        input.scope,
        input.mode,
      );
      if (changed) {
        if (input.scope === "organization")
          await deps.events.publishOrganizationChange?.(organizationId);
        else await deps.events.publishSpaceChange?.(actor.spaceId, "computerDefaults");
      }
      return setting;
    }),
  };
}
