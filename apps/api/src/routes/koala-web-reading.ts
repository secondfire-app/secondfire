import type { KoalaWebReadingDto } from "@rakazo/contracts";
import {
  getKoalaWebReading,
  koalaWebReadingMayManage,
  recordAuditEvent,
  setKoalaReadAllSites,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/** Koala fork, «Consenti sempre la lettura dei siti web»: the space switch in Approvals. */
export function koalaWebReadingRoutes({ authed, deps }: RouterContext) {
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  const status = async (actor: {
    spaceId: string;
    userId: string;
  }): Promise<KoalaWebReadingDto> => {
    const own = scope(actor);
    const [setting, canManage] = await Promise.all([
      getKoalaWebReading(deps.prisma, own),
      koalaWebReadingMayManage(deps.prisma, own),
    ]);
    return { readAllSites: setting.readAllSites, canManage };
  };
  return {
    koalaWebReading: {
      get: authed.koalaWebReading.get.handler(({ context }) => status(context.actor)),
      set: authed.koalaWebReading.set.handler(async ({ context, input }) => {
        const own = scope(context.actor);
        const before = await getKoalaWebReading(deps.prisma, own);
        await setKoalaReadAllSites(deps.prisma, own, input.readAllSites);
        if (before.readAllSites !== input.readAllSites)
          await recordAuditEvent({
            action: input.readAllSites ? "koala.web_reading.enabled" : "koala.web_reading.disabled",
            actor: { type: "user", id: own.userId },
            spaceId: own.spaceId,
            target: { type: "space", id: own.spaceId },
          });
        return status(context.actor);
      }),
    },
  };
}
