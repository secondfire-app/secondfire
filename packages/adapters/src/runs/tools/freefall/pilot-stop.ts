import { randomUUID } from "node:crypto";
import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import type { Actor, MessageBlock, PilotStop } from "@rakazo/contracts";
import { FreefallStopReplySchema } from "@rakazo/contracts";
import { isFreefallEnabled, SECONDFIRE_FREEFALL_PROPOSED_TOOLS } from "@rakazo/core";
import { screenLeaseId } from "@rakazo/core/node/screen-lease";
import type { Prisma, PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  freefallAccess,
} from "@rakazo/db";
import type { z } from "zod";
import { USER_COMPUTER_ACT_TOOL } from "../../../computers/host/user-computer-tools.js";
import { toComputerRef } from "../../../computers/screens/computer-support.js";

type Run = { id: string; spaceId: string; botId: string };
type PilotRunStop = { runId: string; botId: string; started: boolean; device: boolean };
type Confirmation = { runId: string; confirmed: boolean; started: boolean; boot?: string };
type Reply = z.infer<typeof FreefallStopReplySchema>;
type Deps = {
  prisma: PrismaClient;
  sandbox: SandboxProvider;
  events: Pick<ThreadEvents, "notify">;
};

const commands = { in: [...SECONDFIRE_FREEFALL_PROPOSED_TOOLS, USER_COMPUTER_ACT_TOOL] };
const SETTLE_MS = 5_000;

const PILOT_STOPPED_NOTE = "Stopped. The computer confirmed that nothing else will run.";
export const PILOT_STOPPED_STARTED_NOTE =
  "Stopped. A command had already started on the computer: check its result.";
export const PILOT_UNCONFIRMED_NOTE =
  "Stop sent, but the computer has not confirmed it. Check the computer before going on.";

/**
 * In the Stop transaction: revoke the stopped runs' short permissions, cancel the approved
 * commands that never started, and record the request. A command already claimed is
 * reported: the update waits for a worker claiming the same row.
 */
export async function revokePilotWork(
  tx: Prisma.TransactionClient,
  runs: Run[],
  stopId: string = randomUUID(),
): Promise<PilotRunStop[]> {
  const pilot = runs.filter((run) => freefallAccess.enabledForBot(run));
  const ids = pilot.map((run) => run.id);
  if (!ids.length) return [];
  await tx.$executeRaw`DELETE FROM secondfire_freefall_temporary WHERE run_id = ANY(${ids})`;
  await tx.externalEffect.updateMany({
    where: { runId: { in: ids }, kind: commands, status: "approved" },
    data: {
      status: "denied",
      result: { ok: false, completed: 0, freefallStopped: true, stopped: true, uncertain: false },
    },
  });
  const claimed = await tx.externalEffect.findMany({
    where: { runId: { in: ids }, kind: commands, status: "executing" },
    select: { runId: true, kind: true },
  });
  return Promise.all(
    pilot.map(async (run) => {
      const own = claimed.filter((effect) => effect.runId === run.id);
      await tx.$executeRaw`
        INSERT INTO secondfire_pilot_stops (run_id, space_id, stop_id, command_started)
        VALUES (${run.id}, ${run.spaceId}, ${stopId}, ${own.length > 0})
        ON CONFLICT (run_id) DO NOTHING`;
      return {
        runId: run.id,
        botId: run.botId,
        started: own.length > 0,
        // Only the person's own device answers its command; this server cannot.
        device: own.some((effect) => effect.kind === USER_COMPUTER_ACT_TOOL),
      };
    }),
  );
}

async function gate(
  sandbox: Pick<SandboxProvider, "pageBrowser">,
  computer: ComputerRef,
  context: AdapterContext,
  settleMs: number,
): Promise<Reply | undefined> {
  if (computer.kind !== "docker" || !sandbox.pageBrowser) return;
  try {
    const reply = await sandbox.pageBrowser(
      computer,
      { command: "freefall_stop", ...(settleMs && { settleMs }) },
      { ...context, signal: AbortSignal.timeout(settleMs + 10_000) },
    );
    return FreefallStopReplySchema.safeParse(reply).data;
  } catch {
    return;
  }
}

/** Before teardown: the supervisor refuses every later command of the run. */
export function closePilotGate(
  sandbox: Pick<SandboxProvider, "pageBrowser">,
  computer: ComputerRef,
  context: AdapterContext,
) {
  return gate(sandbox, computer, context, 0);
}

/**
 * After teardown: confirmed only when the same supervisor process that closed the gate
 * has nothing of the run still running.
 */
export async function settlePilotGate(
  sandbox: Pick<SandboxProvider, "pageBrowser">,
  computer: ComputerRef,
  context: AdapterContext,
  runId: string,
  closed: Pick<Reply, "boot" | "started"> | undefined,
): Promise<Confirmation> {
  const settled = await gate(sandbox, computer, context, SETTLE_MS);
  return {
    runId,
    confirmed: Boolean(closed && settled && settled.boot === closed.boot && !settled.pending),
    started: Boolean(closed?.started || settled?.started),
    boot: settled?.boot,
  };
}

/** A run without a screen lease: ask the bot's own computer anyway. */
async function confirmOnBotComputer(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  run: { runId: string; botId: string },
  boot?: string | null,
): Promise<Confirmation> {
  const computer = await deps.prisma.computer.findFirst({
    where: { spaceId: actor.spaceId, homeKey: run.botId, kind: "docker" },
    select: { homeKey: true, kind: true, providerRef: true },
  });
  // Nothing was ever started for this bot, so nothing of the run can run there.
  if (!computer?.providerRef) return { runId: run.runId, confirmed: true, started: false };
  const ref = toComputerRef(computer);
  const context = {
    operationId: "stop",
    traceId: "stop",
    spaceId: actor.spaceId,
    userId: actor.userId,
    botId: run.botId,
    runId: run.runId,
    screenLeaseId: screenLeaseId(run.runId, 0),
    signal: new AbortController().signal,
  };
  const closed = boot ? { boot, started: false } : await closePilotGate(deps.sandbox, ref, context);
  return settlePilotGate(deps.sandbox, ref, context, run.runId, closed);
}

async function settle(
  deps: Deps,
  confirmations: Array<Confirmation & { device: boolean }>,
): Promise<PilotStop> {
  for (const { runId, confirmed, device, started, boot } of confirmations) {
    const state = confirmed && !device ? "stopped" : "unconfirmed";
    await deps.prisma.$executeRaw`
      UPDATE secondfire_pilot_stops
      SET state = ${state}, command_started = command_started OR ${started},
        boot = COALESCE(boot, ${boot ?? null}), updated_at = now()
      WHERE run_id = ${runId}`;
  }
  return {
    state: confirmations.every((item) => item.confirmed && !item.device)
      ? "stopped"
      : "unconfirmed",
    commandStarted: confirmations.some((item) => item.started),
  };
}

/**
 * After teardown: the outcome for every stopped Pilot run, recorded so a repeated request
 * reads it again. A Stop sent as a message says so in the chat only now.
 */
export async function finishPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  threadId: string,
  pilot: PilotRunStop[],
  confirmations: Confirmation[],
  note?: { botId: string },
): Promise<PilotStop | undefined> {
  if (!pilot.length) return lastPilotStop(deps, actor, threadId);
  const outcome = await settle(
    deps,
    await Promise.all(
      pilot.map(async (run) => {
        const found =
          confirmations.find((item) => item.runId === run.runId) ??
          (await confirmOnBotComputer(deps, actor, run));
        return { ...found, started: found.started || run.started, device: run.device };
      }),
    ),
  );
  if (note) await postNote(deps, actor, threadId, note.botId, outcome);
  return outcome;
}

/**
 * In the Stop transaction, under the thread lock: a request already seen stops nothing,
 * not even work that started since.
 */
export function unlessRepeated<T>(
  spaceId: string,
  threadId: string,
  stopId: string | undefined,
  cancel: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return async (tx: Prisma.TransactionClient): Promise<T | null> => {
    if (stopId) {
      await tx.$queryRaw`SELECT id FROM threads WHERE id = ${threadId} FOR UPDATE`;
      const seen = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM secondfire_pilot_stops WHERE space_id = ${spaceId} AND stop_id = ${stopId}
        LIMIT 1`;
      if (seen.length) return null;
    }
    return cancel(tx);
  };
}

/** The same request again: its outcome, asking the computers that have not confirmed yet. */
export async function repeatedPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  stopId: string,
): Promise<PilotStop> {
  const rows = await deps.prisma.$queryRaw<
    Array<{ runId: string; botId: string; state: string; started: boolean; boot: string | null }>
  >`
    SELECT s.run_id AS "runId", r."botId" AS "botId", s.state, s.command_started AS started, s.boot
    FROM secondfire_pilot_stops s JOIN runs r ON r.id = s.run_id
    WHERE s.space_id = ${actor.spaceId} AND s.stop_id = ${stopId}`;
  const device = await deps.prisma.externalEffect.findMany({
    where: {
      runId: { in: rows.map((row) => row.runId) },
      kind: USER_COMPUTER_ACT_TOOL,
      status: "executing",
    },
    select: { runId: true },
  });
  return settle(
    deps,
    await Promise.all(
      rows.map(async (row) => {
        const found =
          row.state === "stopped"
            ? { runId: row.runId, confirmed: true, started: false }
            : await confirmOnBotComputer(deps, actor, row, row.boot);
        return {
          ...found,
          started: found.started || row.started,
          device: device.some((effect) => effect.runId === row.runId),
        };
      }),
    ),
  );
}

/**
 * A Stop that found nothing to stop, such as a second press after a lost reply: the chat's
 * last Pilot Stop, unless the chat has run anything since.
 */
async function lastPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  threadId: string,
): Promise<PilotStop | undefined> {
  if (!isFreefallEnabled()) return;
  const [last] = await deps.prisma.$queryRaw<Array<{ stopId: string }>>`
    SELECT s.stop_id AS "stopId"
    FROM secondfire_pilot_stops s JOIN runs r ON r.id = s.run_id
    WHERE s.space_id = ${actor.spaceId} AND r."threadId" = ${threadId}
      AND NOT EXISTS (
        SELECT 1 FROM runs later
        WHERE later."threadId" = ${threadId} AND later."createdAt" > r."createdAt"
          AND later.id NOT IN (SELECT run_id FROM secondfire_pilot_stops WHERE stop_id = s.stop_id))
    ORDER BY r."createdAt" DESC
    LIMIT 1`;
  return last && repeatedPilotStop(deps, actor, last.stopId);
}

async function postNote(
  deps: Deps,
  actor: Pick<Actor, "spaceId">,
  threadId: string,
  botId: string,
  outcome: PilotStop,
) {
  const text =
    outcome.state === "unconfirmed"
      ? PILOT_UNCONFIRMED_NOTE
      : outcome.commandStarted
        ? PILOT_STOPPED_STARTED_NOTE
        : PILOT_STOPPED_NOTE;
  const blocks: MessageBlock[] = [{ kind: "meta", text }];
  const seq = await deps.prisma.$transaction(async (tx) => {
    const message = await createThreadMessageInTransaction(tx, {
      threadId,
      role: "system",
      blocks,
      botId,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: actor.spaceId,
      threadId,
      botId,
      type: "thread.message.created",
      payload: { messageId: message.id, role: "system", blocks },
    });
    return event.seq;
  });
  await deps.events.notify(threadId, seq);
}
