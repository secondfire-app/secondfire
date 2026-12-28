import type { RealtimeFanout } from "@secondfire/adapter-kit";
import type { Prisma } from "../database/client.js";
import { runAsSystemInTransaction } from "../database/row-security.js";
import { accountPreferencesChangesScope, publishSpaceChange } from "../spaces/space-changes.js";

/**
 * A cleared chat drops every card queued in it, whoever queued it: the conversation those
 * messages followed is gone, so none of them goes into the fresh one on its own. Returns the
 * people whose queue changed.
 */
export async function clearChatSendQueue(
  tx: Prisma.TransactionClient,
  threadId: string,
): Promise<string[]> {
  const rows = await runAsSystemInTransaction(
    tx,
    "drop the send queue of a cleared chat",
    () => tx.$queryRaw<Array<{ user_id: string }>>`
      DELETE FROM secondfire_chat_send_queue WHERE thread_id = ${threadId} RETURNING user_id`,
  );
  return [...new Set(rows.map((row) => row.user_id))];
}

/** After the clear commits, each sender's tabs and devices re-read their queue. */
export async function publishChatSendQueueCleared(
  realtime: RealtimeFanout | undefined,
  userIds: string[],
) {
  for (const userId of userIds)
    await publishSpaceChange(realtime, accountPreferencesChangesScope(userId), "chatQueue");
}
