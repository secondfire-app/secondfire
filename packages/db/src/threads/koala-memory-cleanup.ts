import type { Prisma } from "../database/client.js";
import { runAsSystemInTransaction } from "../database/row-security.js";

export async function stageClearedArkbrainMemory(
  tx: Prisma.TransactionClient,
  target: { spaceId: string; threadId: string },
  generation: number,
) {
  if (process.env.KOALA_PILOT !== "1") return;
  await runAsSystemInTransaction(
    tx,
    "stage cleanup for the cleared Arkbrain conversation",
    () =>
      tx.$queryRaw`SELECT 1 FROM koala_stage_arkbrain_event_purge(
      ${target.spaceId}, ${target.threadId}, '', ${generation}
    )`,
  );
}
