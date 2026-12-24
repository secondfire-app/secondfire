import type { Prisma } from "../database/client.js";

/**
 * A member who becomes a guest keeps no Pilot on their bots, in the same transaction: becoming a
 * member again never turns it back on. `guestPilotBots` finds the work to stop afterwards; until
 * then it can no longer use a computer.
 */
export async function removeGuestPilot(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  guest: { organizationId: string; memberUserId: string },
) {
  await tx.$executeRaw`
    DELETE FROM secondfire_pilot_bots p USING bots b, spaces s
    WHERE b.id = p.bot_id AND s.id = p.space_id AND b."userId" = ${guest.memberUserId}
      AND s."organizationId" = ${guest.organizationId}`;
}
