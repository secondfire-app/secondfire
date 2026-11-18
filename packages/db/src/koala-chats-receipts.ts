import type { PrismaClient } from "./database/client.js";
import type { KoalaAccessScope } from "./koala-access.js";
import { listMemoryReceipts } from "./koala-memory-receipts.js";
import { runAsSystem } from "./database/row-security.js";

/** Memory remains agent-wide. Its receipts survive, but private conversation references do not. */
export function koalaChatMemoryReceipts(db: PrismaClient, scope: KoalaAccessScope, path: string) {
  return runAsSystem(
    "read permitted memory receipts with private chat references redacted",
    async () => {
      const rows = await listMemoryReceipts(db, scope.spaceId, path);
      if (!rows.length) return [];
      const permitted = await db.$queryRaw<Array<{ id: string; linked: boolean }>>`
      SELECT id,("sourceThreadId" IS NULL OR koala_can_read_thread("sourceThreadId",${scope.userId}))
        AND ("sourceMessageId" IS NULL OR koala_chats_can_read_message("sourceMessageId",${scope.userId})) AS linked
      FROM koala_memory_receipts WHERE "spaceId"=${scope.spaceId} AND id=ANY(${rows.map((row) => row.id)}::text[])
        AND koala_can_see_memory_receipt("spaceId","botId",path,${scope.userId})`;
      const visibility = new Map(permitted.map((row) => [row.id, row.linked]));
      return rows
        .filter((row) => visibility.has(row.id))
        .map((row) =>
          visibility.get(row.id)
            ? row
            : {
                ...row,
                sourceThreadId: null,
                sourceMessageId: null,
                sourceAuthorName: null,
                routineName: null,
              },
        );
    },
  );
}
