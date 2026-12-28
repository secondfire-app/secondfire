import { ACTIVE_RUN_STATUSES } from "@secondfire/core";
import { Prisma } from "../database/client.js";
import { markPilotRuns } from "./secondfire-freefall-access.js";

/**
 * A member about to become a guest keeps no Pilot on their bots, in the same transaction: becoming
 * a member again never turns it back on. What waits to begin there with Pilot is marked first, so
 * `guestPilotBots` finds it to stop afterwards; until then it can no longer use a computer.
 */
export async function removeGuestPilot(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  guest: { organizationId: string; memberUserId: string },
) {
  const theirs = Prisma.sql`b."userId" = ${guest.memberUserId}
    AND s."organizationId" = ${guest.organizationId}`;
  await markPilotRuns(
    tx,
    Prisma.sql`r.status = ANY(${[...ACTIVE_RUN_STATUSES]}::text[]) AND r."botId" IN (
      SELECT b.id FROM bots b JOIN spaces s ON s.id = b."spaceId" WHERE ${theirs})`,
  );
  await tx.$executeRaw`
    DELETE FROM secondfire_pilot_bots p USING bots b, spaces s
    WHERE b.id = p.bot_id AND s.id = p.space_id AND ${theirs}`;
}
