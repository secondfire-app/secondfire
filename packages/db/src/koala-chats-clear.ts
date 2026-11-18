import type { Prisma } from "./database/client.js";

/** Capture origins before deleting messages: the source foreign key becomes null afterwards. */
export async function koalaChatHelperThreads(
  tx: Prisma.TransactionClient,
  input: { spaceId: string; botId: string; threadId: string },
) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT DISTINCT t.id FROM threads t JOIN runs r ON r."threadId"=t.id
    JOIN messages m ON m.id=r."sourceMessageId"
    WHERE t."spaceId"=${input.spaceId} AND t."helperBotId"=${input.botId}
      AND r.trigger='helper' AND m."threadId"=${input.threadId}`;
  return {
    spaceId: input.spaceId,
    helperBotId: input.botId,
    id: { in: rows.map((row) => row.id) },
  };
}
