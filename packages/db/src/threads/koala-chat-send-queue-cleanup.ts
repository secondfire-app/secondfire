import type { Prisma } from "../database/client.js";
import { runAsSystemInTransaction } from "../database/row-security.js";

/**
 * A cleared chat drops every card queued in it, whoever queued it: the conversation those
 * messages followed is gone, so none of them goes into the fresh one on its own.
 */
export async function clearChatSendQueue(tx: Prisma.TransactionClient, threadId: string) {
  if (process.env.KOALA_PILOT !== "1") return;
  await runAsSystemInTransaction(
    tx,
    "drop the send queue of a cleared chat",
    () => tx.$executeRaw`DELETE FROM koala_chat_send_queue WHERE thread_id = ${threadId}`,
  );
}
