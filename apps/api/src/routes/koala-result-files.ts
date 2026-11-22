import { ORPCError } from "@orpc/server";
import {
  KoalaResultFilesError,
  koalaResultFilesSetting,
  setKoalaResultFilesAutoAttach,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/** Koala fork, file dei risultati in chat (22/11/2026): «Allega da solo i file dei risultati». */
export function koalaResultFilesRoutes({ authed, deps }: RouterContext) {
  const api = authed.koalaResultFiles;
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  return {
    koalaResultFiles: {
      get: api.get.handler(({ context }) =>
        koalaResultFilesSetting(deps.prisma, scope(context.actor)),
      ),
      set: api.set.handler(async ({ context, input }) => {
        try {
          await setKoalaResultFilesAutoAttach(deps.prisma, scope(context.actor), input.autoAttach);
        } catch (error) {
          if (!(error instanceof KoalaResultFilesError)) throw error;
          throw new ORPCError(error.code, { message: error.message });
        }
        return koalaResultFilesSetting(deps.prisma, scope(context.actor));
      }),
    },
  };
}
