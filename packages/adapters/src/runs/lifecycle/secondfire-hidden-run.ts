import type { RunStatus } from "@rakazo/contracts";
import { isTerminal } from "@rakazo/core";
import type { Run } from "@rakazo/db";
import {
  accountDeactivated,
  cancelDeactivatedAccountRuns,
  cancelPausedSpaceRuns,
  runAsSystem,
  spacePaused,
} from "@rakazo/db";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { passCancelledChatTurn } from "./chat-wait.js";

/**
 * Our row policy hides a run from its own owner once the Space is paused or the person is
 * deactivated or removed, so the job that should stop it finds nothing. This looks again as the
 * system, only to recognize those three cases and cancel that one run. It never returns a run it
 * read as the system: one that may start again is read once more as its owner.
 */
export async function recheckHiddenRun(
  deps: ExecutorDeps,
  runId: string,
  cancelRunOfFormerMember: (deps: ExecutorDeps, run: Run) => Promise<void>,
): Promise<Run | null> {
  await runAsSystem("cancel a run its owner may no longer start", async () => {
    const run = await deps.prisma.run.findUnique({ where: { id: runId } });
    if (!run || isTerminal(run.status as RunStatus)) return;
    if (await accountDeactivated(deps.prisma, run.userId)) {
      if (!(await cancelDeactivatedAccountRuns(deps.prisma, deps.events, run.userId, runId)))
        return;
    } else if (await spacePaused(deps.prisma, run.spaceId)) {
      // Nothing waiting behind it starts: a paused Space starts no runs.
      await cancelPausedSpaceRuns(deps.prisma, deps.events, run.spaceId, runId);
      return;
    } else {
      const member = await deps.prisma.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: run.spaceId, userId: run.userId } },
        select: { id: true },
      });
      if (member) return;
      await cancelRunOfFormerMember(deps, run);
    }
    await passCancelledChatTurn(deps, { ...run, routine: null });
  });
  return deps.prisma.run.findUnique({ where: { id: runId } });
}
