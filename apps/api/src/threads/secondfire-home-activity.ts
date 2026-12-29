import type { PrismaClient } from "@secondfire/db";

type Job = {
  id: string;
  botId: string;
  status: string;
  startedAt: Date | null;
  completedAt: Date | null;
};

/** Only jobs already visible in activity. The lease says who is working, never who may see the screen. */
export async function homeActivity(prisma: PrismaClient, spaceId: string, jobs: readonly Job[]) {
  const activeIds = jobs.filter((job) => job.status === "running").map((job) => job.id);
  const leases = activeIds.length
    ? await prisma.computerExecutionLease.findMany({
        where: { runId: { in: activeIds }, computer: { spaceId }, expiresAt: { gt: new Date() } },
        select: { runId: true, botId: true },
      })
    : [];
  const computer = new Map(leases.map((lease) => [lease.runId, lease.botId]));
  return (job: Job) => {
    // The recent list reports the completion time when known and falls back to the last update.
    // Only the former gives a valid end for a span. A requeued job can still have an old start.
    const running = job.status === "running";
    const started =
      job.startedAt &&
      (running ||
        ((job.status === "completed" || job.status === "failed") &&
          job.completedAt &&
          job.completedAt >= job.startedAt));
    return {
      startedAt: started ? job.startedAt?.toISOString() : undefined,
      computer: running && computer.get(job.id) === job.botId,
    };
  };
}
