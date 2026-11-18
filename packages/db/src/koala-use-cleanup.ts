import type { Prisma } from "./database/client.js";

/** Shares clearThread's transaction and lock, retaining all explicitly common records. */
export async function koalaUseClearThread(tx: Prisma.TransactionClient, threadId: string) {
  await tx.$queryRaw`SELECT koala_use_clear_thread(${threadId})::text`;
  await tx.$queryRaw`SELECT koala_use_clear_thread_files(${threadId})::text`;
}
