import { ORPCError } from "@orpc/server";
import {
  KOALA_SPACE_DEFAULT_COLOR,
  KoalaSpaceLookError,
  koalaSpaceLookCanEdit,
  koalaSpaceLooks,
  setKoalaSpaceLook,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/** Koala fork, koala dell'azienda (21/11/2026): the color of the company's koala. */
export function koalaSpaceLookRoutes({ authed, deps }: RouterContext) {
  const api = authed.koalaSpaceLook;
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  return {
    koalaSpaceLook: {
      list: api.list.handler(async ({ context }) => {
        const looks = await koalaSpaceLooks(deps.prisma, context.actor.userId);
        return {
          looks,
          color:
            looks.find((look) => look.spaceId === context.actor.spaceId)?.color ??
            KOALA_SPACE_DEFAULT_COLOR,
          canEdit: await koalaSpaceLookCanEdit(deps.prisma, scope(context.actor)),
        };
      }),
      set: api.set.handler(async ({ context, input }) => {
        try {
          return await setKoalaSpaceLook(deps.prisma, scope(context.actor), input.color);
        } catch (error) {
          if (!(error instanceof KoalaSpaceLookError)) throw error;
          throw new ORPCError(error.code, { message: error.message });
        }
      }),
    },
  };
}
