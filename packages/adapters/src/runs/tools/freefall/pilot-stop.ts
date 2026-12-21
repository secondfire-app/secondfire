import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import type { PilotStop } from "@rakazo/contracts";
import { FreefallStopReplySchema } from "@rakazo/contracts";
import { SECONDFIRE_FREEFALL_PROPOSED_TOOLS } from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import { freefallAccess } from "@rakazo/db";

type Run = { id: string; spaceId: string; botId: string };
export type PilotRunStop = { runId: string; started: boolean };
type Confirmation = PilotRunStop & { confirmed: boolean };

const commands = { in: [...SECONDFIRE_FREEFALL_PROPOSED_TOOLS] };

/**
 * In the Stop transaction: revoke the stopped runs' short permissions and cancel the
 * approved commands that never started. A command already under way is reported.
 */
export async function revokePilotWork(
  tx: Prisma.TransactionClient,
  runs: Run[],
): Promise<PilotRunStop[]> {
  const ids = runs.filter((run) => freefallAccess.enabledForBot(run)).map((run) => run.id);
  if (!ids.length) return [];
  await tx.$executeRaw`DELETE FROM secondfire_freefall_temporary WHERE run_id = ANY(${ids})`;
  await tx.externalEffect.updateMany({
    where: { runId: { in: ids }, kind: commands, status: "approved" },
    data: {
      status: "denied",
      result: { ok: false, completed: 0, freefallStopped: true, stopped: true, uncertain: false },
    },
  });
  const started = await tx.externalEffect.findMany({
    where: { runId: { in: ids }, kind: commands, status: "executing" },
    select: { runId: true },
  });
  return ids.map((runId) => ({ runId, started: started.some((e) => e.runId === runId) }));
}

/** Ask the computer to refuse every further click of this lease. No reply means no confirmation. */
export async function confirmPilotStop(
  sandbox: Pick<SandboxProvider, "pageBrowser">,
  computer: ComputerRef,
  context: AdapterContext,
  run: PilotRunStop,
): Promise<Confirmation> {
  const unconfirmed = { ...run, confirmed: false };
  if (computer.kind !== "docker" || !sandbox.pageBrowser) return unconfirmed;
  try {
    const reply = FreefallStopReplySchema.safeParse(
      await sandbox.pageBrowser(
        computer,
        { command: "freefall_stop" },
        { ...context, signal: AbortSignal.timeout(10_000) },
      ),
    );
    if (!reply.success) return unconfirmed;
    return { ...run, confirmed: true, started: run.started || reply.data.started };
  } catch {
    return unconfirmed;
  }
}

/**
 * Stop is confirmed only when every computer that held a stopped run replied. A run
 * without a screen lease cannot click: every command first checks a live lease.
 */
export function pilotStopOutcome(
  runs: PilotRunStop[],
  confirmations: Confirmation[],
): PilotStop | undefined {
  if (!runs.length) return;
  return {
    state: confirmations.every((item) => item.confirmed) ? "stopped" : "unconfirmed",
    commandStarted: [...runs, ...confirmations].some((item) => item.started),
  };
}
