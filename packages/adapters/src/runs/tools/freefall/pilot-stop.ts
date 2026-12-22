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
type Computer = { id: string; homeKey: string; kind: string; providerRef: string | null };
/** One computer a stopped Pilot run must confirm on, as it stood at Stop. */
type PilotTarget = {
  threadId: string;
  stopId: string;
  runId: string;
  botId: string;
  computerId: string;
  computer: ComputerRef | null;
  started: boolean;
  device: boolean;
};
type Confirmation = {
  runId: string;
  computerId: string;
  confirmed: boolean;
  started: boolean;
  boot?: string;
};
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

/** What Stop tells the person, in the chat or by message, once the computers answered. */
export function pilotStopNote(outcome: PilotStop) {
  if (outcome.state === "unconfirmed") return PILOT_UNCONFIRMED_NOTE;
  return outcome.commandStarted ? PILOT_STOPPED_STARTED_NOTE : PILOT_STOPPED_NOTE;
}

/**
 * In the Stop transaction: record the request, even one that finds nothing, so the same id
 * never stops later work. Then revoke the stopped Pilot runs' short permissions, cancel their
 * approved commands that never started, and note each computer that must confirm, as it is
 * now. A command already claimed is reported: the update waits for a worker claiming the row.
 */
export async function revokePilotWork(
  tx: Prisma.TransactionClient,
  request: { spaceId: string; threadId: string; stopId?: string },
  runs: Run[],
  leases: Array<{ computerId: string; runId: string }>,
  computers: Computer[],
): Promise<PilotTarget[]> {
  const { spaceId, threadId } = request;
  // A client's id is kept even with the lab off, so the same request never stops later work.
  const stopId = request.stopId ?? (isFreefallEnabled() ? randomUUID() : undefined);
  if (stopId)
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_stops (thread_id, stop_id, space_id)
      VALUES (${threadId}, ${stopId}, ${spaceId})
      ON CONFLICT DO NOTHING`;
  if (!stopId || !isFreefallEnabled()) return [];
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
  const targets: PilotTarget[] = [];
  for (const run of pilot) {
    const own = claimed.filter((effect) => effect.runId === run.id);
    const leased = computers.filter((computer) =>
      leases.some((lease) => lease.runId === run.id && lease.computerId === computer.id),
    );
    // A run without a screen lease is asked on the bot's own computer.
    const asked = leased.length
      ? leased
      : await tx.computer.findMany({
          where: { spaceId, homeKey: run.botId, kind: "docker" },
          select: { id: true, homeKey: true, kind: true, providerRef: true },
        });
    for (const computer of asked.length ? asked : [undefined]) {
      targets.push({
        threadId,
        stopId,
        runId: run.id,
        botId: run.botId,
        // No computer to ask is recorded too, and it never counts as confirmed.
        computerId: computer?.id ?? "",
        computer: computer?.providerRef ? toComputerRef(computer) : null,
        started: own.length > 0,
        // Only the person's own device answers its command; this server cannot.
        device: own.some((effect) => effect.kind === USER_COMPUTER_ACT_TOOL),
      });
    }
  }
  for (const target of targets) {
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_stop_runs
        (thread_id, stop_id, run_id, computer_id, computer, space_id, command_started, device)
      VALUES (${threadId}, ${stopId}, ${target.runId}, ${target.computerId},
        ${target.computer ? JSON.stringify(target.computer) : null}::jsonb, ${spaceId},
        ${target.started}, ${target.device})
      ON CONFLICT DO NOTHING`;
  }
  return targets;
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
 * After teardown: confirmed only when the supervisor process that closed the gate answers
 * again with nothing of the run still running. The boot kept is the one that closed it:
 * a later process never vouches for an earlier one.
 */
export async function settlePilotGate(
  sandbox: Pick<SandboxProvider, "pageBrowser">,
  computer: ComputerRef,
  context: AdapterContext,
  target: { runId: string; computerId: string },
  closed: Pick<Reply, "boot" | "started"> | undefined,
): Promise<Confirmation> {
  const settled = await gate(sandbox, computer, context, SETTLE_MS);
  return {
    ...target,
    confirmed: Boolean(closed && settled && settled.boot === closed.boot && !settled.pending),
    started: Boolean(closed?.started || settled?.started),
    boot: closed?.boot,
  };
}

/** Ask a computer that the Stop did not reach while tearing down, as it stood at Stop. */
async function askComputer(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  target: Pick<PilotTarget, "runId" | "botId" | "computerId" | "computer">,
  boot?: string | null,
): Promise<Confirmation> {
  const { runId, computerId, computer } = target;
  if (!computer) return { runId, computerId, confirmed: false, started: false };
  const context = {
    operationId: "stop",
    traceId: "stop",
    spaceId: actor.spaceId,
    userId: actor.userId,
    botId: target.botId,
    runId,
    screenLeaseId: screenLeaseId(runId, 0),
    signal: new AbortController().signal,
  };
  const closed = boot
    ? { boot, started: false }
    : await closePilotGate(deps.sandbox, computer, context);
  return settlePilotGate(deps.sandbox, computer, context, { runId, computerId }, closed);
}

/**
 * Records each answer and reads the request's outcome back. A confirmation already recorded
 * stays, even when a reply that came at the same time was not one.
 */
async function settle(
  deps: Deps,
  request: { threadId: string; stopId: string },
  answers: Array<Confirmation & { device: boolean }>,
): Promise<PilotStop> {
  for (const { runId, computerId, confirmed, device, started, boot } of answers) {
    const state = confirmed && !device ? "stopped" : "unconfirmed";
    await deps.prisma.$executeRaw`
      UPDATE secondfire_pilot_stop_runs
      SET state = CASE WHEN state = 'stopped' THEN state ELSE ${state} END,
        command_started = command_started OR ${started},
        boot = COALESCE(boot, ${boot ?? null}), updated_at = now()
      WHERE run_id = ${runId} AND computer_id = ${computerId}`;
  }
  const rows = await deps.prisma.$queryRaw<Array<{ state: string; started: boolean }>>`
    SELECT state, command_started AS started FROM secondfire_pilot_stop_runs
    WHERE thread_id = ${request.threadId} AND stop_id = ${request.stopId}`;
  return {
    // No computer to ask is no confirmation.
    state: rows.length && rows.every((row) => row.state === "stopped") ? "stopped" : "unconfirmed",
    commandStarted: rows.some((row) => row.started),
  };
}

/**
 * After teardown: the outcome for every computer the stopped Pilot runs used, recorded so a
 * repeated request reads it again. A Stop sent as a message says so in the chat only now.
 */
export async function finishPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  request: { threadId: string; stopId?: string },
  pilot: PilotTarget[],
  confirmations: Array<Confirmation | undefined>,
  note?: { botId: string },
): Promise<PilotStop | undefined> {
  const { threadId } = request;
  const [first] = pilot;
  // A request with its own id that found nothing answers so; it never inherits an outcome.
  if (!first) return request.stopId ? undefined : lastPilotStop(deps, actor, threadId);
  const answers = await Promise.all(
    pilot.map(async (target) => {
      const found =
        confirmations.find(
          (item) => item?.runId === target.runId && item.computerId === target.computerId,
        ) ?? (await askComputer(deps, actor, target));
      return { ...found, started: found.started || target.started, device: target.device };
    }),
  );
  const outcome = await settle(deps, first, answers);
  if (note) await postNote(deps, actor, threadId, note.botId, outcome);
  return outcome;
}

/**
 * In the Stop transaction, under the thread lock: a request this chat already saw stops
 * nothing, not even work that started since.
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
        SELECT 1 FROM secondfire_pilot_stops
        WHERE space_id = ${spaceId} AND thread_id = ${threadId} AND stop_id = ${stopId}`;
      if (seen.length) return null;
    }
    return cancel(tx);
  };
}

/**
 * The same request again: its outcome, asking again only the computers that have not
 * confirmed, as they stood at the first Stop. A request that found nothing answers as it did.
 */
export async function repeatedPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  threadId: string,
  stopId: string,
): Promise<PilotStop | undefined> {
  const rows = await deps.prisma.$queryRaw<
    Array<{
      runId: string;
      botId: string;
      computerId: string;
      computer: ComputerRef | null;
      state: string;
      device: boolean;
      boot: string | null;
    }>
  >`
    SELECT s.run_id AS "runId", r."botId" AS "botId", s.computer_id AS "computerId", s.computer,
      s.state, s.device, s.boot
    FROM secondfire_pilot_stop_runs s JOIN runs r ON r.id = s.run_id
    WHERE s.space_id = ${actor.spaceId} AND s.thread_id = ${threadId} AND s.stop_id = ${stopId}`;
  if (!rows.length) return;
  const answers = await Promise.all(
    rows
      .filter((row) => row.state !== "stopped")
      .map(async (row) => ({
        ...(await askComputer(deps, actor, row, row.boot)),
        device: row.device,
      })),
  );
  return settle(deps, { threadId, stopId }, answers);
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
    FROM secondfire_pilot_stop_runs s JOIN runs r ON r.id = s.run_id
    WHERE s.space_id = ${actor.spaceId} AND s.thread_id = ${threadId}
      AND NOT EXISTS (
        SELECT 1 FROM runs later
        WHERE later."threadId" = ${threadId} AND later."createdAt" > r."createdAt"
          AND later.id NOT IN (
            SELECT run_id FROM secondfire_pilot_stop_runs
            WHERE thread_id = s.thread_id AND stop_id = s.stop_id))
    ORDER BY r."createdAt" DESC
    LIMIT 1`;
  return last && repeatedPilotStop(deps, actor, threadId, last.stopId);
}

async function postNote(
  deps: Deps,
  actor: Pick<Actor, "spaceId">,
  threadId: string,
  botId: string,
  outcome: PilotStop,
) {
  const blocks: MessageBlock[] = [{ kind: "meta", text: pilotStopNote(outcome) }];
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
