import { randomUUID } from "node:crypto";
import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import type { Actor, MessageBlock, PilotStop } from "@rakazo/contracts";
import { FreefallBootReplySchema, FreefallStopReplySchema } from "@rakazo/contracts";
import { ClientError, isFreefallEnabled, SECONDFIRE_FREEFALL_PROPOSED_TOOLS } from "@rakazo/core";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  freefallAccess,
  Prisma,
} from "@rakazo/db";
import { USER_COMPUTER_ACT_TOOL } from "../../../computers/host/user-computer-tools.js";
import { advisoryLock } from "../../../locks/advisory-lock.js";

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
  effectIds: string[];
};
/** A computer start Stop burned: no work uses it again until Docker proves it ended. */
type BurnedStart = {
  computerId: string;
  boot: string;
  spaceId: string;
  botId: string;
  userId: string;
  computer: ComputerRef;
};
type StopDeps = { prisma: PrismaClient; sandbox: Pick<SandboxProvider, "pageBrowser"> };
type Deps = StopDeps & { events: Pick<ThreadEvents, "notify"> };

const commands = { in: [...SECONDFIRE_FREEFALL_PROPOSED_TOOLS, USER_COMPUTER_ACT_TOOL] };
const STOP_TIMEOUT_MS = 20_000;
const NOTHING: PilotStop = { state: "nothing", commandStarted: false };

const PILOT_STOPPED_NOTE = "Stopped. The computer was turned off, so nothing else will run.";
const PILOT_STOPPED_STARTED_NOTE =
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

/** Stop marks a computer start under this lock, and a run records its start under it too. */
const BOOT_LOCK = "secondfire-pilot-boot";
/** Starts of the computer a new Pilot run tries before it gives up. */
const STARTS = 3;
/** The supervisor's answer to a Pilot request on a start that ended. */
const PILOT_COMPUTER_STOPPED = "pilot_computer_stopped";

class PilotComputerStoppedError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "Stop turned off the computer this task started on, so it cannot go on. Start a new task to use the computer again.",
      "secondfire_pilot_computer_stopped",
    );
  }
}

class PilotStopUnconfirmedError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "The computer has not confirmed an earlier Stop, so nothing new was started on it. Try again in a moment; if it keeps happening, check the computer.",
      "secondfire_pilot_stop_unconfirmed",
    );
  }
}

/**
 * Records the computer start a Pilot run begins on, unless Stop already asked for that start
 * or the run was stopped. Stop flips the run and marks the start in one transaction, under the
 * same lock: whichever commits first, a run never records a start Stop asked for.
 */
async function recordStart(
  prisma: PrismaClient,
  run: { id: string; spaceId: string; botId: string },
  userId: string,
  computerId: string,
  computer: ComputerRef,
  boot: string,
) {
  const { id, spaceId, botId } = run;
  return prisma.$transaction(async (tx) => {
    const live = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM runs WHERE id = ${id} AND status = 'running' FOR SHARE`;
    if (!live.length) return "stopped" as const;
    await advisoryLock(tx, BOOT_LOCK, computerId);
    const asked = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM secondfire_pilot_burned_starts
      WHERE computer_id = ${computerId} AND boot = ${boot}`;
    if (asked.length) return "asked" as const;
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_runs (run_id, space_id, user_id, bot_id, computer_id, computer, boot)
      VALUES (${id}, ${spaceId}, ${userId}, ${botId}, ${computerId},
        ${JSON.stringify(computer)}::jsonb, ${boot})
      ON CONFLICT (run_id) DO NOTHING`;
    return "recorded" as const;
  });
}

/**
 * Before any work uses a computer: each start a Stop burned on it is turned off again, which is
 * safe because no work can use that start. Without Docker's proof the work is refused, and the
 * next try asks again. One indexed read when nothing was burned.
 */
async function turnOffBurnedStarts(deps: StopDeps, computerId: string) {
  const starts = await deps.prisma.$queryRaw<BurnedStart[]>`
    SELECT ${burnedColumns} FROM secondfire_pilot_burned_starts b
    WHERE b.computer_id = ${computerId}`;
  if (starts.length && !(await turnOffStarts(deps, starts))) throw new PilotStopUnconfirmedError();
}

/**
 * The run's computer. A Pilot run on a private Docker computer of its bot alone records the
 * start it began on and names it in every later request, so none reaches the computer once
 * Stop turned it off. It stays a Pilot run until it ends, even after the list changed: when
 * it resumes, it asks only for that start and never starts the computer again. A start Stop
 * burned is never used again: any work on the computer first turns it off, then starts anew.
 */
export async function pilotComputer(
  deps: StopDeps,
  run: { id: string; spaceId: string; userId: string | null; botId: string },
  computerId: string,
  context: AdapterContext,
  provision: () => Promise<ComputerRef>,
): Promise<ComputerRef> {
  const { id, spaceId, userId, botId } = run;
  const [kept] = await deps.prisma.$queryRaw<Array<{ boot: string }>>`
    SELECT boot FROM secondfire_pilot_runs WHERE run_id = ${id}`;
  if (kept) {
    context.pilotBoot = kept.boot;
    return provision().catch((error: unknown) => {
      throw String(error).includes(PILOT_COMPUTER_STOPPED)
        ? new PilotComputerStoppedError()
        : error;
    });
  }
  await turnOffBurnedStarts(deps, computerId);
  if (!isFreefallEnabled() || !freefallAccess.enabledForBot(run) || !userId) return provision();
  const owner = { spaceId, userId, botId };
  if (!(await freefallAccess.isPrivateComputer(deps.prisma, owner, computerId, "docker")))
    return provision();
  for (let start = 1; start <= STARTS; start += 1) {
    const computer = await provision();
    const reply = await deps.sandbox.pageBrowser?.(computer, { command: "freefall_boot" }, context);
    const boot = FreefallBootReplySchema.safeParse(reply).data?.boot;
    // Turned off right after it started: start it again.
    if (!boot) continue;
    const recorded = await recordStart(deps.prisma, run, userId, computerId, computer, boot);
    if (recorded === "stopped") throw new Error("This run was stopped.");
    if (recorded === "recorded") {
      context.pilotBoot = boot;
      return computer;
    }
    // A Stop burned this start meanwhile: turn it off, then start the computer anew.
    await turnOffBurnedStarts(deps, computerId);
  }
  throw new Error("The computer did not report when it started.");
}

/**
 * In the Stop transaction: record the request, even one that finds nothing, so the same id
 * never stops later work. Then revoke the stopped Pilot runs' short permissions, cancel their
 * approved commands that never started, and mark the computer start each began on, which no
 * work uses again. A command already claimed, or whose outcome is unknown, is reported.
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
          botId: string;
          userId: string;
          computerId: string;
          computer: ComputerRef;
          boot: string;
        }>
      >`
        SELECT run_id AS "runId", bot_id AS "botId", user_id AS "userId",
          computer_id AS "computerId", computer, boot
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
    where: { runId: { in: pilotIds }, kind: commands, status: { in: ["executing", "uncertain"] } },
    select: { id: true, runId: true, kind: true },
  });
  for (const computerId of [...new Set(registered.map((row) => row.computerId))].sort())
    await advisoryLock(tx, BOOT_LOCK, computerId);
  const targets: PilotTarget[] = [];
  for (const run of pilot) {
    const own = claimed.filter((effect) => effect.runId === run.id);
    const base = { threadId, stopId, runId: run.id, botId: run.botId, started: own.length > 0 };
    const row = registered.find((item) => item.runId === run.id);
    if (row) targets.push({ ...base, ...row, device: false, effectIds: [] });
    // Only the person's own device ends its command; this server cannot.
    const device = own.filter((effect) => effect.kind === USER_COMPUTER_ACT_TOOL);
    if (device.length)
      targets.push({
        ...base,
        userId: null,
        computerId: "",
        computer: null,
        boot: null,
        device: true,
        effectIds: device.map((effect) => effect.id),
      });
  }
  // The start belongs to the computer: deleting the chat or the run keeps it burned.
  for (const row of registered)
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_burned_starts
        (computer_id, boot, space_id, bot_id, user_id, computer)
      SELECT ${row.computerId}, ${row.boot}, ${spaceId}, ${row.botId}, ${row.userId},
        ${JSON.stringify(row.computer)}::jsonb
      WHERE EXISTS (SELECT 1 FROM computers WHERE id = ${row.computerId})
      ON CONFLICT DO NOTHING`;
  for (const target of targets) {
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_stop_runs
        (thread_id, stop_id, run_id, computer_id, space_id, bot_id, user_id, computer, boot,
          command_started, device, effect_ids)
      VALUES (${threadId}, ${stopId}, ${target.runId}, ${target.computerId}, ${spaceId},
        ${target.botId}, ${target.userId},
        ${target.computer ? JSON.stringify(target.computer) : null}::jsonb, ${target.boot},
        ${target.started}, ${target.device}, ${target.effectIds}::text[])
      ON CONFLICT DO NOTHING`;
  }
  return targets;
}

const burnedColumns = Prisma.sql`b.computer_id AS "computerId", b.boot, b.space_id AS "spaceId",
  b.bot_id AS "botId", b.user_id AS "userId", b.computer`;

/**
 * Turns off a burned start of a computer, if it still runs. A computer that another bot can
 * use by now stays on, and the start stays burned. Only Docker's proof clears it.
 */
async function turnOffStart(deps: StopDeps, start: BurnedStart) {
  const { computerId, boot, spaceId, botId, userId, computer } = start;
  if (!deps.sandbox.pageBrowser) return false;
  const context = {
    operationId: "stop",
    traceId: "stop",
    spaceId,
    userId,
    botId,
    signal: AbortSignal.timeout(STOP_TIMEOUT_MS),
  };
  try {
    // Checked again right before turning it off.
    const owner = { spaceId, userId, botId };
    if (!(await freefallAccess.isPrivateComputer(deps.prisma, owner, computerId, "docker")))
      return false;
    const request = { command: "freefall_stop", boot } as const;
    const reply = await deps.sandbox.pageBrowser(computer, request, context);
    if (!FreefallStopReplySchema.safeParse(reply).success) return false;
  } catch {
    return false;
  }
  await deps.prisma.$executeRaw`
    DELETE FROM secondfire_pilot_burned_starts WHERE computer_id = ${computerId} AND boot = ${boot}`;
  return true;
}

/** Whether Docker proved that every one of these starts ended. */
async function turnOffStarts(deps: StopDeps, starts: BurnedStart[]) {
  const proofs = await Promise.all(starts.map((start) => turnOffStart(deps, start)));
  return proofs.every(Boolean);
}

/** Right after the runs stopped, alongside their teardown: the starts they burned. */
export async function stopPilotComputers(
  deps: StopDeps,
  actor: Pick<Actor, "spaceId">,
  pilot: PilotTarget[],
) {
  const starts = new Map<string, BurnedStart>();
  for (const { computerId, boot, botId, userId, computer } of pilot)
    if (boot && userId && computer)
      starts.set(`${computerId} ${boot}`, {
        computerId,
        boot,
        botId,
        userId,
        computer,
        spaceId: actor.spaceId,
      });
  await turnOffStarts(deps, [...starts.values()]);
}

/** Device commands confirm only once all of them finished with a known result. */
const settleDevices = Prisma.sql`
  UPDATE secondfire_pilot_stop_runs s
  SET state = CASE
      WHEN cardinality(s.effect_ids) > 0 AND NOT EXISTS (
        SELECT 1 FROM unnest(s.effect_ids) AS e(id)
        WHERE NOT EXISTS (
          SELECT 1 FROM external_effects x
          WHERE x.id = e.id AND x.status = 'completed'
            AND COALESCE(x.result->>'uncertain', 'false') <> 'true'))
      THEN 'stopped' ELSE 'unconfirmed' END,
    updated_at = now()`;

type Outcome = { state: string; started: boolean };
const outcomeOf = (rows: Outcome[]): PilotStop =>
  rows.length
    ? {
        state: rows.every((row) => row.state === "stopped") ? "stopped" : "unconfirmed",
        commandStarted: rows.some((row) => row.started),
      }
    : NOTHING;

/**
 * The request's outcome, read back after its computers were asked. A computer is stopped once
 * its start is no longer burned, and a recorded "stopped" never goes back.
 */
async function settle(deps: Deps, request: { threadId: string; stopId: string }) {
  const { threadId, stopId } = request;
  await deps.prisma.$executeRaw`
    UPDATE secondfire_pilot_stop_runs s
    SET state = CASE WHEN EXISTS (
        SELECT 1 FROM secondfire_pilot_burned_starts b
        WHERE b.computer_id = s.computer_id AND b.boot = s.boot)
      THEN 'unconfirmed' ELSE 'stopped' END,
      updated_at = now()
    WHERE s.thread_id = ${threadId} AND s.stop_id = ${stopId} AND NOT s.device
      AND s.state <> 'stopped'`;
  await deps.prisma.$executeRaw`
    ${settleDevices}
    WHERE s.thread_id = ${threadId} AND s.stop_id = ${stopId} AND s.device AND s.state <> 'stopped'`;
  return outcomeOf(
    await deps.prisma.$queryRaw<Outcome[]>`
      SELECT state, command_started AS started FROM secondfire_pilot_stop_runs
      WHERE thread_id = ${threadId} AND stop_id = ${stopId}`,
  );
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
  note?: { botId: string },
): Promise<PilotStop> {
  const { threadId } = request;
  const [first] = pilot;
  // A request with its own id that found nothing answers so; it never inherits an outcome.
  if (!first) return request.stopId ? NOTHING : chatPilotStop(deps, actor, threadId);
  const outcome = await settle(deps, first);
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
 * The same request again: its outcome, after turning off again the starts it burned that
 * Docker has not proved ended. A request that found nothing answers so.
 */
export async function repeatedPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  threadId: string,
  stopId: string,
): Promise<PilotStop> {
  const burned = await deps.prisma.$queryRaw<BurnedStart[]>`
    SELECT DISTINCT ${burnedColumns}
    FROM secondfire_pilot_stop_runs s
    JOIN secondfire_pilot_burned_starts b ON b.computer_id = s.computer_id AND b.boot = s.boot
    WHERE s.space_id = ${actor.spaceId} AND s.thread_id = ${threadId} AND s.stop_id = ${stopId}`;
  await turnOffStarts(deps, burned);
  return settle(deps, { threadId, stopId });
}

/**
 * A Stop without an id that found nothing to stop, such as a second press after a lost reply
 * or after Docker stayed silent: each start of this chat's bots still burned is turned off
 * again, and the chat's device commands still unconfirmed are read again.
 */
async function chatPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  threadId: string,
): Promise<PilotStop> {
  const burned = await deps.prisma.$queryRaw<Array<BurnedStart & { started: boolean }>>`
    SELECT ${burnedColumns}, EXISTS (
        SELECT 1 FROM secondfire_pilot_stop_runs s
        WHERE s.computer_id = b.computer_id AND s.boot = b.boot AND s.command_started) AS started
    FROM secondfire_pilot_burned_starts b
    WHERE b.space_id = ${actor.spaceId}
      AND b.bot_id IN (SELECT "botId" FROM runs WHERE "threadId" = ${threadId})`;
  const proofs = await Promise.all(burned.map((start) => turnOffStart(deps, start)));
  const devices = await deps.prisma.$queryRaw<Outcome[]>`
    ${settleDevices}
    WHERE s.space_id = ${actor.spaceId} AND s.thread_id = ${threadId} AND s.device
      AND s.state <> 'stopped'
    RETURNING s.state, s.command_started AS started`;
  return outcomeOf([
    ...burned.map((start, index) => ({
      state: proofs[index] ? "stopped" : "unconfirmed",
      started: start.started,
    })),
    ...devices,
  ]);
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
