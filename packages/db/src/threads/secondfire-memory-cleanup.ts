import { isSecondfirePilot } from "@secondfire/core";
import type { Prisma } from "../database/client.js";
import { runAsSystemInTransaction } from "../database/row-security.js";

export async function stageClearedArkbrainMemory(
  tx: Prisma.TransactionClient,
  target: { spaceId: string; threadId: string },
  generation: number,
) {
  if (!isSecondfirePilot()) return;
  await runAsSystemInTransaction(
    tx,
    "stage cleanup for the cleared Arkbrain conversation",
    () =>
      tx.$queryRaw`SELECT 1 FROM secondfire_stage_arkbrain_event_purge(
      ${target.spaceId}, ${target.threadId}, '', ${generation}
    )`,
  );
}
