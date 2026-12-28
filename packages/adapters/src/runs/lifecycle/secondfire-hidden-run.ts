import type { RunStatus } from "@secondfire/contracts";
import { isTerminal } from "@secondfire/core";
import type { Run } from "@secondfire/db";
import {
  accountDeactivated,
  cancelDeactivatedAccountRuns,
  cancelPausedSpaceRuns,
  runAsSystem,
  spacePaused,
} from "@secondfire/db";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { passCancelledChatTurn } from "./chat-wait.js";

/** Asked again under the thread's lock: the person may have returned since the first look. */
export async function isBackInSpace(
  db: Pick<ExecutorDeps["prisma"], "spaceMember">,
  { spaceId, userId }: Pick<Run, "spaceId" | "userId">,
): Promise<boolean> {
  const where = { spaceId_userId: { spaceId, userId } };
  return Boolean(await db.spaceMember.findUnique({ where, select: { id: true } }));
}

/**
 * Our row policy hides a run from its own owner once the Space is paused or the person is
 * deactivated or removed, so the job that should stop it finds nothing. This looks again as the
 * system, only to recognize those three cases and cancel that one run. It never returns a run it
 * read as the system: one that may start again is read once more as its owner.
 */
export async function recheckHiddenRun(
  deps: ExecutorDeps,
  runId: string,
  cancelRunOfFormerMember: (deps: ExecutorDeps, run: Run) => Promise<boolean>,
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
      if (await isBackInSpace(deps.prisma, run)) return;
      if (!(await cancelRunOfFormerMember(deps, run))) return;
    }
    await passCancelledChatTurn(deps, { ...run, routine: null });
  });
  return deps.prisma.run.findUnique({ where: { id: runId } });
}
