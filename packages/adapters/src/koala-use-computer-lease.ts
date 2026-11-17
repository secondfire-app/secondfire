import type { Prisma } from "@rakazo/db";
import { currentDbContext, runAsSystemInTransaction } from "@rakazo/db";

/** An expired lease can name a previous private run. Reclaiming it reveals only its fence.
 * The caller already locked the current worker claim; keep every content read in tenant scope.
 */
export async function koalaUseReclaimExecutionLease<T>(
  tx: Prisma.TransactionClient,
  input: { computerId: string; botId: string; runId: string; workerId?: string; runFence?: number },
  reclaim: () => Promise<T>,
): Promise<T> {
  const tenant = currentDbContext();
  if (tenant?.kind !== "tenant" || input.workerId === undefined) return reclaim();
  const [owned] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT r.id FROM runs r JOIN bots b ON b.id=r."botId"
    WHERE r.id=${input.runId} AND r."userId"=${tenant.userId} AND r."spaceId"=${tenant.spaceId}
      AND b.id=${input.botId} AND b."computerId"=${input.computerId}
      AND r.status='running' AND r."leaseOwner"=${input.workerId}
      AND r."leaseFence"=${input.runFence} AND r."leaseExpiresAt">clock_timestamp()`;
  if (!owned) throw new Error("Resource not found");
  return runAsSystemInTransaction(
    tx,
    "reclaim only an expired computer lease for the authenticated worker claim",
    reclaim,
  );
}
