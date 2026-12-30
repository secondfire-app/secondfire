import type { ThreadMessage } from "@secondfire/contracts";
import type { Prisma } from "@secondfire/db";
import { toThreadMessages } from "./thread-message-pages.js";

/** Those of the lines that a page starting at `olderCursor` leaves out, for a chat that has more. */
export async function lateLinesBefore(
  tx: Prisma.TransactionClient,
  threadId: string,
  ids: string[] = [],
  olderCursor: number | null,
): Promise<{ placed?: ThreadMessage[] }> {
  if (!ids.length || olderCursor === null) return {};
  const rows = await tx.message.findMany({
    where: { threadId, id: { in: ids }, seq: { lt: olderCursor } },
    orderBy: { seq: "asc" },
  });
  return rows.length ? { placed: await toThreadMessages(tx, rows) } : {};
}
