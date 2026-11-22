import { koalaTakenAgentNames } from "@rakazo/db";
import type { RouterContext } from "./context.js";

/**
 * Koala fork, nome dalla scheda (22/11/2026): the list names already used in the person's space,
 * so that the names Koala proposes are free. Anyone in the space may ask: the answer holds only
 * names of Koala's own list.
 */
export function koalaAgentNamesRoutes({ authed, deps }: RouterContext) {
  return {
    koalaAgentNames: {
      taken: authed.koalaAgentNames.taken.handler(async ({ context }) => ({
        names: await koalaTakenAgentNames(deps.prisma, context.actor.spaceId),
      })),
    },
  };
}
