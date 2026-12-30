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
      const result = await changeBlock(deps.prisma, actor, input, deps.events);
      if (result === "changed")
        await deps.events.publishSpaceChange?.(actor.spaceId, "phoneBlocks");
      return result;
    }),
    // Whoever may buy a number may say that theirs was not bought: each user, for themselves.
    numberPurchase: routes.numberPurchase.handler(async ({ context: { actor } }) =>
      deps.phoneCalls?.enabled(actor.spaceId)
        ? deps.phoneCalls.purchases.unsettled(actor.userId)
        : null,
    ),
    declareNumberAbsent: routes.declareNumberAbsent.handler(
      async ({ context: { actor }, input: { id } }) =>
        deps.phoneCalls?.enabled(actor.spaceId)
          ? deps.phoneCalls.purchases.declareAbsent(actor, id)
          : "unchanged",
    ),
  };
}
