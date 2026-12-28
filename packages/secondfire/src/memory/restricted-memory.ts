import type { AdapterContext } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { runAsSystem } from "@secondfire/db";

export async function markRestrictedMemory(
  db: Pick<PrismaClient, "$executeRaw">,
  context: AdapterContext,
  results: Iterable<{ sensitivity: number }>,
) {
  if (!Array.from(results).some(({ sensitivity }) => sensitivity === 3)) return;
  await protectMemoryThread(db, context);
  if (context.modelLocation !== "local" && context.modelLocation !== "enclave")
    throw new Error("Restricted memory requires a verified in-house turn");
}

export async function markRestrictedMemoryWrite(
  db: Pick<PrismaClient, "$executeRaw">,
  context: AdapterContext,
  handle: { sensitivity: number },
) {
  if (handle.sensitivity === 3 && context.runId) await protectMemoryThread(db, context);
}

async function protectMemoryThread(db: Pick<PrismaClient, "$executeRaw">, context: AdapterContext) {
  if (!context.threadId || !context.runId) throw new Error("Missing memory turn");
  const count = await runAsSystem(
    "protect a turn before exposing restricted memory",
    () =>
      db.$executeRaw`
      INSERT INTO secondfire_restricted_memory_threads (thread_id)
      SELECT r."threadId" FROM runs r
      WHERE r.id = ${context.runId} AND r."threadId" = ${context.threadId}
        AND r."spaceId" = ${context.spaceId} AND r."userId" = ${context.userId}
      ON CONFLICT (thread_id) DO UPDATE SET thread_id = EXCLUDED.thread_id
    `,
  );
  if (count !== 1) throw new Error("Could not protect this memory turn");
}

export async function hasRestrictedMemory(
  prisma: Pick<PrismaClient, "$queryRaw">,
  threadId: string,
) {
  const [row] = await prisma.$queryRaw<{ restricted: boolean }[]>`
    SELECT EXISTS (SELECT FROM secondfire_restricted_memory_threads WHERE thread_id = ${threadId}) AS restricted
  `;
  return row?.restricted === true;
}
