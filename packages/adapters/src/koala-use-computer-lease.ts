import type { Prisma, PrismaClient } from "@rakazo/db";
import {
  assertKoalaComputerAudience,
  currentDbContext,
  IsolationError,
  runAsSystem,
  runAsSystemInTransaction,
} from "@rakazo/db";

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
  const [owned] = await tx.$queryRaw<
    Array<{
      koalaBaseId: string | null;
      koalaAudienceKey: string | null;
      koalaQuarantined: boolean;
    }>
  >`
    SELECT c."koalaBaseId",c."koalaAudienceKey",c."koalaQuarantined" FROM runs r JOIN bots b ON b.id=r."botId"
    JOIN computers c ON c.id=${input.computerId} AND NOT c."koalaQuarantined"
    WHERE r.id=${input.runId} AND r."userId"=${tenant.userId} AND r."spaceId"=${tenant.spaceId}
      AND b.id=${input.botId} AND b."computerId"=COALESCE(c."koalaBaseId",c.id)
      AND r.status='running' AND r."leaseOwner"=${input.workerId}
      AND r."leaseFence"=${input.runFence} AND r."leaseExpiresAt">clock_timestamp()`;
  if (!owned) throw new Error("Resource not found");
  await assertKoalaComputerAudience(
    tx,
    { ...tenant, botId: input.botId, runId: input.runId },
    owned,
  );
  return runAsSystemInTransaction(
    tx,
    "reclaim only an expired computer lease for the authenticated worker claim",
    reclaim,
  );
}

/** Leases taken by `koalaUseManualExecutionLease` in this process, released the same way. */
const manualLeases = new WeakSet<object>();

/**
 * A person's own computer operation (turning it on, a reset or update, starting to teach) holds
 * the computer under a run that no chat owns (`boot:<uuid>`, `reset:<uuid>`, `teach:<uuid>`).
 * The chat barrier on `computer_execution_leases` accepts only runs of a chat the person may
 * write, so with the restricted role those operations failed with an internal error, and an
 * expired lease left by a colleague's private chat could not be taken over at all.
 *
 * The person must see the agent on that computer, in their own space and with the access rules
 * of the company (checked here in tenant scope: otherwise «not found»). Then only the lease row is
 * written as system: it carries the computer, the agent, a fence and an expiry, no content.
 */
export async function koalaUseManualExecutionLease<T extends object | null>(
  prisma: Pick<PrismaClient, "computer" | "run" | "$queryRaw">,
  input: { computerId: string; botId: string; workerId?: string; audienceRunId?: string },
  acquire: () => Promise<T>,
): Promise<T> {
  const tenant = currentDbContext();
  if (tenant?.kind !== "tenant" || input.workerId !== undefined) return acquire();
  const attached = {
    bots: { some: { id: input.botId, spaceId: tenant.spaceId, archivedAt: null } },
  };
  const disk = await prisma.computer.findFirst({
    where: {
      id: input.computerId,
      spaceId: tenant.spaceId,
      koalaQuarantined: false,
      OR: [attached, { koalaBase: attached }],
    },
    select: { userId: true, koalaBaseId: true, koalaAudienceKey: true, koalaQuarantined: true },
  });
  if (!disk) throw new IsolationError();
  if (disk.koalaBaseId) {
    if (input.audienceRunId) {
      const waiting = await prisma.run.findFirst({
        where: {
          id: input.audienceRunId,
          botId: input.botId,
          spaceId: tenant.spaceId,
          userId: tenant.userId,
          status: "waiting_takeover",
        },
        select: { id: true },
      });
      if (!waiting) throw new IsolationError();
    } else if (disk.userId !== tenant.userId) throw new IsolationError();
    await assertKoalaComputerAudience(
      prisma,
      { ...tenant, botId: input.botId, runId: input.audienceRunId },
      disk,
    );
  }
  const lease = await runAsSystem(
    "hold the computer for a manual operation on an agent the person sees",
    acquire,
  );
  if (lease) manualLeases.add(lease);
  return lease;
}

/** The release of a lease taken by `koalaUseManualExecutionLease`, which the person cannot see. */
export function koalaUseManualLeaseRelease(
  lease: object | null,
  release: () => Promise<void>,
): Promise<void> {
  if (!lease || !manualLeases.has(lease)) return release();
  return runAsSystem("release the computer lease of this manual operation", release);
}
