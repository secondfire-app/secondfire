import { blockedNumbers, changeBlock, showPhoneBlocks } from "@secondfire/adapters";
import type { RouterContext } from "../context.js";
export function phoneBlockRoutes({ deps, authed: { spaceSettings: routes } }: RouterContext) {
  return {
    blockAccess: routes.blockAccess.handler(async ({ context: { actor } }) =>
      showPhoneBlocks(deps.prisma, actor, deps.phoneCalls?.enabled(actor.spaceId) ?? false),
    ),
    blockedNumbers: routes.blockedNumbers.handler(({ context: { actor } }) =>
      blockedNumbers(deps.prisma, actor),
    ),
    changeBlock: routes.changeBlock.handler(async ({ context: { actor }, input }) => {
      const result = await changeBlock(deps.prisma, actor, input);
      if (result === "changed")
        await deps.events.publishSpaceChange?.(actor.spaceId, "phoneBlocks");
      return result;
    }),
  };
}
