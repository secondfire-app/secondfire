import type { PrismaClient } from "../generated/prisma/client.js";

// Outside the public record-key enum. Neither an imported source key nor editing a
// collection's keys can certify a copy that the worker did not finish.
export const BOARD_COPY_KEY = "secondfire_board_ticket";

// Keep the same snapshot check in the deferred drop. A return to a previous release
// can change the original ticket or comments after a successful copy. Names are
// snapshots. Removing an account clears its foreign keys without editing the ticket.
export async function boardCopyIds(prisma: PrismaClient) {
  const rows = await prisma.$queryRaw<{ id: string; receipt: string }[]>`
    SELECT t.id, 'board:' || md5(jsonb_build_array(
      t.id, b."ticketPrefix", t.number, t.title, t.status, t.priority, t.description,
      t."archivedAt", (
        SELECT jsonb_agg(jsonb_build_array(date_trunc('minute', c."createdAt"), c.body)
                         ORDER BY c."createdAt", c.id)
        FROM ticket_comments c WHERE c."ticketId" = t.id
      )
    )::text) AS receipt
    FROM tickets t JOIN boards b ON b.id = t."boardId"
    WHERE b."spaceId" = t."spaceId" AND NOT EXISTS (
      SELECT 1 FROM ticket_comments c WHERE c."ticketId" = t.id AND c."spaceId" <> t."spaceId"
    )
  `;
  return new Map(rows.map(({ id, receipt }) => [id, receipt]));
}
