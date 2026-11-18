import type { BoardEvent } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import { koalaTicketCommentWhere, koalaTicketWhere } from "./koala-access-tickets.js";
import { runAsTenant } from "./database/row-security.js";

/** A transient update must not disclose an inaccessible ticket or a private comment's existence. */
export function koalaUseBoardEventVisible(
  db: PrismaClient,
  actor: { spaceId: string; userId: string },
  event: BoardEvent,
) {
  return runAsTenant(actor, async () => {
    if (event.spaceId !== actor.spaceId) return false;
    if (event.commentId)
      return Boolean(
        await db.ticketComment.findFirst({
          where: {
            id: event.commentId,
            spaceId: actor.spaceId,
            ...(event.ticketId ? { ticketId: event.ticketId } : {}),
            AND: [await koalaTicketCommentWhere(db, actor)],
          },
          select: { id: true },
        }),
      );
    if (event.ticketId)
      return Boolean(
        await db.ticket.findFirst({
          where: {
            id: event.ticketId,
            spaceId: actor.spaceId,
            ...(await koalaTicketWhere(db, actor)),
          },
          select: { id: true },
        }),
      );
    return true;
  });
}
