import { randomUUID } from "node:crypto";
import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import type { Actor, MessageBlock, PilotStop } from "@rakazo/contracts";
import { FreefallBootReplySchema, FreefallStopReplySchema } from "@rakazo/contracts";
import { isFreefallEnabled, SECONDFIRE_FREEFALL_PROPOSED_TOOLS } from "@rakazo/core";
import type { Prisma, PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  freefallAccess,
} from "@rakazo/db";
import { USER_COMPUTER_ACT_TOOL } from "../../../computers/host/user-computer-tools.js";

type Run = { id: string; spaceId: string; botId: string };
/** One computer a stopped Pilot run must confirm on: the one it started on. */
type PilotTarget = {
  threadId: string;
  stopId: string;
  runId: string;
  botId: string;
  userId: string | null;
  computerId: string;
  computer: ComputerRef | null;
  boot: string | null;
  started: boolean;
  device: boolean;
};
type Confirmation = { runId: string; computerId: string; confirmed: boolean };
type Deps = {
  prisma: PrismaClient;
  sandbox: SandboxProvider;
  events: Pick<ThreadEvents, "notify">;
};

const commands = { in: [...SECONDFIRE_FREEFALL_PROPOSED_TOOLS, USER_COMPUTER_ACT_TOOL] };
const STOP_TIMEOUT_MS = 20_000;
const NOTHING: PilotStop = { state: "nothing", commandStarted: false };

const PILOT_STOPPED_NOTE = "Stopped. The computer was turned off, so nothing else will run.";
export const PILOT_STOPPED_STARTED_NOTE =
  "Stopped. A command had already started on the computer: check its result.";
export const PILOT_UNCONFIRMED_NOTE =
  "Stop sent, but the computer has not confirmed it. Check the computer before going on.";
const PILOT_NOTHING_NOTE = "Nothing was running on a computer.";

/** What Stop tells the person, in the chat or by message, once the computers answered. */
export function pilotStopNote(outcome: PilotStop) {
  if (outcome.state === "nothing") return PILOT_NOTHING_NOTE;
  if (outcome.state === "unconfirmed") return PILOT_UNCONFIRMED_NOTE;
  return outcome.commandStarted ? PILOT_STOPPED_STARTED_NOTE : PILOT_STOPPED_NOTE;
}

/**
 * When a Pilot run first uses its computer: a private Docker computer of this bot alone makes
 * the run a Pilot run until it ends, and the computer's start is recorded. Every later request
 * of the run names that start, so none reaches the computer once Stop turned it off, even after
 * it started again. A run already stopped records nothing and gets no computer.
 */
export async function registerPilotRun(
  deps: { prisma: PrismaClient; sandbox: Pick<SandboxProvider, "pageBrowser"> },
  run: { id: string; spaceId: string; userId: string | null; botId: string },
  computerId: string,
  computer: ComputerRef,
  context: AdapterContext,
) {
  const { id, spaceId, userId, botId } = run;
  if (!isFreefallEnabled() || !freefallAccess.enabledForBot(run) || !userId) return;
  const kept = async (db: Pick<PrismaClient, "$queryRaw">) =>
    (
      await db.$queryRaw<Array<{ boot: string }>>`
        SELECT boot FROM secondfire_pilot_runs WHERE run_id = ${id}`
    )[0]?.boot;
  // A run resumed after a restart keeps the start it began on.
  const before = await kept(deps.prisma);
  if (before) {
    context.pilotBoot = before;
    return;
  }
  const owner = { spaceId, userId, botId };
  if (
    computer.kind !== "docker" ||
    !(await freefallAccess.isPrivateComputer(deps.prisma, owner, computerId, "docker"))
  )
    return;
  const reply = await deps.sandbox.pageBrowser?.(computer, { command: "freefall_boot" }, context);
  const boot = FreefallBootReplySchema.safeParse(reply).data?.boot;
  if (!boot) throw new Error("The computer did not report when it started.");
  // Stop flips the run in its own transaction: this waits for it, then sees the run stopped.
  const recorded = await deps.prisma.$transaction(async (tx) => {
    const live = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM runs WHERE id = ${id} AND status = 'running' FOR SHARE`;
    if (!live.length) return;
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_runs (run_id, space_id, user_id, bot_id, computer_id, computer, boot)
      VALUES (${id}, ${spaceId}, ${userId}, ${botId}, ${computerId},
        ${JSON.stringify(computer)}::jsonb, ${boot})
      ON CONFLICT (run_id) DO NOTHING`;
    return kept(tx);
  });
  if (!recorded) throw new Error("This run was stopped.");
  context.pilotBoot = recorded;
}

/**
 * In the Stop transaction: record the request, even one that finds nothing, so the same id
 * never stops later work. Then revoke the stopped Pilot runs' short permissions, cancel their
 * approved commands that never started, and note the computer each started on. A command
 * already claimed is reported: the update waits for a worker claiming the row.
 */
export async function revokePilotWork(
  tx: Prisma.TransactionClient,
  request: { spaceId: string; threadId: string; stopId?: string },
  runs: Run[],
) {
  const { spaceId, threadId } = request;
  const ids = runs.map((run) => run.id);
  const registered = ids.length
    ? await tx.$queryRaw<
        Array<{
          runId: string;
          userId: string;
          computerId: string;
          computer: ComputerRef;
          boot: string;
        }>
      >`
        SELECT run_id AS "runId", user_id AS "userId", computer_id AS "computerId", computer, boot
        FROM secondfire_pilot_runs WHERE run_id = ANY(${ids})`
    : [];
  // A run that started as a Pilot run stays one, even after the list or the switch changed.
  const pilot = runs.filter(
    (run) =>
      registered.some((row) => row.runId === run.id) ||
      (isFreefallEnabled() && freefallAccess.enabledForBot(run)),
  );
  // A client's id is kept even with the lab off, so the same request never stops later work.
  const stopId = request.stopId ?? (pilot.length ? randomUUID() : undefined);
  if (stopId)
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_stops (thread_id, stop_id, space_id)
      VALUES (${threadId}, ${stopId}, ${spaceId})
      ON CONFLICT DO NOTHING`;
  const pilotIds = pilot.map((run) => run.id);
  if (!stopId || !pilotIds.length) return [];
  await tx.$executeRaw`DELETE FROM secondfire_freefall_temporary WHERE run_id = ANY(${pilotIds})`;
  await tx.externalEffect.updateMany({
    where: { runId: { in: pilotIds }, kind: commands, status: "approved" },
    data: {
      status: "denied",
      result: { ok: false, completed: 0, freefallStopped: true, stopped: true, uncertain: false },
    },
  });
  const claimed = await tx.externalEffect.findMany({
    where: { runId: { in: pilotIds }, kind: commands, status: "executing" },
    select: { runId: true, kind: true },
  });
  const targets: PilotTarget[] = [];
  for (const run of pilot) {
    const own = claimed.filter((effect) => effect.runId === run.id);
    const base = { threadId, stopId, runId: run.id, botId: run.botId, started: own.length > 0 };
    const row = registered.find((item) => item.runId === run.id);
    if (row) targets.push({ ...base, ...row, device: false });
    // Only the person's own device answers its command; this server cannot.
    if (own.some((effect) => effect.kind === USER_COMPUTER_ACT_TOOL))
      targets.push({
        ...base,
        userId: null,
        computerId: "",
        computer: null,
        boot: null,
        device: true,
      });
  }
  for (const target of targets) {
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_stop_runs
        (thread_id, stop_id, run_id, computer_id, space_id, command_started, device)
      VALUES (${threadId}, ${stopId}, ${target.runId}, ${target.computerId}, ${spaceId},
        ${target.started}, ${target.device})
      ON CONFLICT DO NOTHING`;
  }
  return targets;
}

/**
 * Turns off the computer a stopped Pilot run started on, if that start still runs. A computer
 * that another bot can use by now stays on, and its Stop stays unconfirmed.
 */
async function stopComputer(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  target: Pick<PilotTarget, "runId" | "botId" | "userId" | "computerId" | "computer" | "boot">,
): Promise<Confirmation> {
  const { runId, botId, userId, computerId, computer, boot } = target;
  const answer = { runId, computerId, confirmed: false };
  if (!computer || !boot || !userId || !deps.sandbox.pageBrowser) return answer;
  const owner = { spaceId: actor.spaceId, userId, botId };
  const context = {
    operationId: "stop",
    traceId: "stop",
    spaceId: actor.spaceId,
    userId: actor.userId,
    botId,
    runId,
    signal: AbortSignal.timeout(STOP_TIMEOUT_MS),
  };
  try {
    // Checked again right before turning it off.
    if (!(await freefallAccess.isPrivateComputer(deps.prisma, owner, computerId, "docker")))
      return answer;
    const request = { command: "freefall_stop", boot } as const;
    const reply = await deps.sandbox.pageBrowser(computer, request, context);
    return { ...answer, confirmed: FreefallStopReplySchema.safeParse(reply).success };
  } catch {
    return answer;
  }
}

/** Right after the runs stopped, alongside their teardown. */
export function stopPilotComputers(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  pilot: PilotTarget[],
) {
  return Promise.all(
    pilot.filter((target) => !target.device).map((target) => stopComputer(deps, actor, target)),
  );
}

/**
 * Records each answer and reads the request's outcome back. A confirmation already recorded
 * stays, even when a reply that came at the same time was not one. A device never confirms.
 */
async function settle(
  deps: Deps,
  request: { threadId: string; stopId: string },
  answers: Confirmation[],
): Promise<PilotStop> {
  for (const { runId, computerId, confirmed } of answers) {
    const state = confirmed ? "stopped" : "unconfirmed";
    await deps.prisma.$executeRaw`
      UPDATE secondfire_pilot_stop_runs
      SET state = CASE WHEN state = 'stopped' THEN state ELSE ${state} END, updated_at = now()
      WHERE run_id = ${runId} AND computer_id = ${computerId} AND NOT device`;
  }
  const rows = await deps.prisma.$queryRaw<
    Array<{ state: string; started: boolean; device: boolean }>
  >`
    SELECT state, command_started AS started, device FROM secondfire_pilot_stop_runs
    WHERE thread_id = ${request.threadId} AND stop_id = ${request.stopId}`;
  if (!rows.length) return NOTHING;
  return {
    state: rows.every((row) => row.state === "stopped" && !row.device) ? "stopped" : "unconfirmed",
    commandStarted: rows.some((row) => row.started),
  };
}

/**
 * After teardown: the outcome for every computer the stopped Pilot runs started on, recorded
 * so a repeated request reads it again. A Stop sent as a message says so in the chat only now.
 */
export async function finishPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  request: { threadId: string; stopId?: string },
  pilot: PilotTarget[],
  answers: Confirmation[],
  note?: { botId: string },
): Promise<PilotStop | undefined> {
  const { threadId } = request;
  const [first] = pilot;
  // A request with its own id that found nothing answers so; it never inherits an outcome.
  if (!first) return request.stopId ? NOTHING : lastPilotStop(deps, actor, threadId);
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
 * confirmed, on the start each run began on. A request that found nothing answers so.
 */
export async function repeatedPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  threadId: string,
  stopId: string,
): Promise<PilotStop> {
  const rows = await deps.prisma.$queryRaw<
    Array<{
      runId: string;
      botId: string;
      userId: string | null;
      computerId: string;
      computer: ComputerRef | null;
      boot: string | null;
      state: string;
      device: boolean;
    }>
  >`
    SELECT s.run_id AS "runId", r."botId" AS "botId", p.user_id AS "userId",
      s.computer_id AS "computerId", p.computer, p.boot, s.state, s.device
    FROM secondfire_pilot_stop_runs s JOIN runs r ON r.id = s.run_id
      LEFT JOIN secondfire_pilot_runs p ON p.run_id = s.run_id AND p.computer_id = s.computer_id
    WHERE s.space_id = ${actor.spaceId} AND s.thread_id = ${threadId} AND s.stop_id = ${stopId}`;
  if (!rows.length) return NOTHING;
  const answers = await Promise.all(
    rows
      .filter((row) => row.state !== "stopped" && !row.device)
      .map((row) => stopComputer(deps, actor, row)),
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
