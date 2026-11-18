import type { RunStatus } from "@rakazo/contracts";
import { isTerminal } from "@rakazo/core";
import {
  appendEventInTransaction,
  cancelRunsInTransaction,
  createPendingSteeringRun,
  currentDbContext,
  runAsSystem,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { ExecutorDeps } from "./runs/executor/executor-deps.js";
import { wakeRun } from "./runs/wakeups/wake-run.js";

export const KOALA_RUN_ACCESS_REVOKED =
  "Cancelled: the person who started this work no longer has access to this agent or chat.";

/** A job runs as the person who started the work. Once that person can no longer reach the
 * agent or the chat (grant removed, left the company), agent access hides the work from its own
 * job: it would stay queued and be rescanned forever. Re-read it as system and end it, as the
 * original does for a former member. Work whose person still has access is never touched here.
 */
export async function koalaCancelRunWithoutAccess(deps: ExecutorDeps, runId: string) {
  // Only a person's context can hide existing work; system work that finds nothing is done.
  if (currentDbContext()?.kind !== "tenant") return;
  const cancelled = await runAsSystem("end queued work whose person lost access", () =>
    deps.prisma.$transaction(async (tx) => {
      const [run] = await tx.$queryRaw<
        Array<{
          id: string;
          taskId: string;
          userId: string;
          spaceId: string;
          threadId: string;
          botId: string;
          status: string;
          reachable: boolean;
        }>
      >`SELECT r.id,r."taskId",r."userId",r."spaceId",r."threadId",r."botId",r.status,
          (koala_effective_bot_access(r."botId",r."userId")->>'level'<>'hidden'
            AND koala_can_see_thread(r."threadId",r."userId")) AS reachable
        FROM runs r WHERE r.id=${runId} FOR UPDATE`;
      if (!run || isTerminal(run.status as RunStatus)) return null;
      if (run.reachable) {
        // Hidden for another reason than lost access: leave it for whoever can explain it.
        getLogger().warn("koala.run.hidden_from_own_job", { "run.id": runId });
        return null;
      }
      const [stopped] = await cancelRunsInTransaction(tx, [run], new Date());
      if (!stopped) return null;
      await tx.run.update({ where: { id: run.id }, data: { error: KOALA_RUN_ACCESS_REVOKED } });
      const event = await appendEventInTransaction(tx, {
        spaceId: run.spaceId,
        threadId: run.threadId,
        botId: run.botId,
        runId: run.id,
        type: "run.cancelled",
        payload: {},
      });
      // Other people's messages waited behind this work; give them their own.
      const continuationId = await createPendingSteeringRun(tx, run);
      return { run, seq: event.seq, continuationId };
    }),
  );
  if (!cancelled) return;
  getLogger().warn("koala.run.cancelled_access_revoked", {
    "run.id": runId,
    "bot.id": cancelled.run.botId,
    "space.id": cancelled.run.spaceId,
  });
  await deps.events.notify(cancelled.run.threadId, cancelled.seq).catch(() => undefined);
  await deps.events.publishSpaceChange?.(cancelled.run.spaceId, "runs");
  if (cancelled.continuationId) await wakeRun(deps.jobs, cancelled.continuationId);
}
