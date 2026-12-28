import { initialBotMemory, MEMORY_INDEX_PATH } from "@secondfire/contracts";
import { memoryWriteKey } from "./arkbrain-documents.js";
import { ArkbrainMemoryStore } from "./arkbrain-memory-store.js";
import type { MemoryConnection, MemoryDependencies } from "./organization-memory.js";

export async function seedOrganizationBotMemory(
  deps: MemoryDependencies,
  connection: MemoryConnection,
  signal: AbortSignal,
) {
  const org = connection.organization_id;
  const rows = await deps.prisma.$queryRaw<
    { id: string; name: string; spaceId: string; author_id: string }[]
  >`
    SELECT b.id, b.name, b."spaceId", seed.author_id
    FROM secondfire_arkbrain_bot_seeds seed JOIN bots b ON b.id = seed.bot_id
    WHERE seed.organization_id = ${org}
    ORDER BY b."createdAt", b.id
  `;
  const store = new ArkbrainMemoryStore(deps.prisma, deps.secrets, connection);
  for (const row of rows) {
    const context = {
      spaceId: row.spaceId,
      userId: row.author_id,
      operationId: "seed-memory",
      traceId: row.id,
      signal,
    };
    const owner = { scope: "bot" as const, botId: row.id, path: MEMORY_INDEX_PATH };
    if (!(await store.read(owner, context)).documents.length) {
      await store.commit(
        {
          ...owner,
          content: initialBotMemory(row.name),
          idempotencyKey: memoryWriteKey("initial-bot-memory", row.id),
          expectedRevision: 0,
        },
        context,
      );
    }
    await deps.prisma
      .$executeRaw`DELETE FROM secondfire_arkbrain_bot_seeds WHERE bot_id = ${row.id}`;
  }
}
