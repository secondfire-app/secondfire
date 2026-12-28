import type { AdapterContext, ComputerRef, SandboxProvider } from "@secondfire/adapter-kit";
import type { RunStatus } from "@secondfire/contracts";
import { FreefallStopReplySchema } from "@secondfire/contracts";
import { ClientError, isSecondfirePilot, isTerminal } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { freefallAccess, Prisma } from "@secondfire/db";
import { advisoryLock } from "../../../locks/advisory-lock.js";

/** A computer start Stop burned: no work uses it again until the computer proves it ended. */
export type BurnedStart = {
  computerId: string;
  boot: string;
  spaceId: string;
  botId: string;
  userId: string;
  computer: ComputerRef;
  /** A job of Pilot was on this start, or was about to be. */
  beside: boolean;
};
export type StopDeps = { prisma: PrismaClient; sandbox: Pick<SandboxProvider, "pageBrowser"> };

/** Stop burns a computer start under this lock; work is let onto the computer under it too. */
export const BOOT_LOCK = "secondfire-pilot-boot";
/** Starts of the computer work tries before it gives up. */
export const STARTS = 3;
const STOP_TIMEOUT_MS = 20_000;

export const burnedColumns = Prisma.sql`b.computer_id AS "computerId", b.boot,
  b.space_id AS "spaceId", b.bot_id AS "botId", b.user_id AS "userId", b.computer,
  EXISTS (SELECT 1 FROM secondfire_pilot_runs p WHERE p.computer_id = b.computer_id
    AND p.boot = b.boot AND p.browser IS NOT NULL) AS beside`;

class PilotStopUnconfirmedError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "The computer has not confirmed an earlier Stop, so nothing new was started on it. Try again in a moment; if it keeps happening, check the computer.",
      "secondfire_pilot_stop_unconfirmed",
    );
  }
}

class PilotStoppedMeanwhileError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "Stop turned the computer off while it was being started. Press Start again to start it.",
      "secondfire_pilot_stopped_meanwhile",
    );
  }
}

export class PilotComputerGoneError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "The computer Stop turned off is no longer there, so nothing was started in its place. Restart the computer to start a new one.",
      "secondfire_pilot_computer_gone",
    );
  }
}

/**
 * Turns off a burned start of a computer, if it still runs, and records the computer's proof
 * that it ended. Only the bot's own computer is turned off: for one that is gone, shared, or
 * whose bot or owner changed, the computer is only asked whether that start already ended.
 * Nothing but that proof settles the start. With `force`, Docker turns it off from outside,
 * so a computer with no room left for another process stops too.
 */
async function turnOffStart(deps: StopDeps, start: BurnedStart, force?: true) {
  const { computerId, boot, spaceId, botId, userId, computer, beside } = start;
  if (!deps.sandbox.pageBrowser) return false;
  const context = {
    operationId: "stop",
    traceId: "stop",
    spaceId,
    userId,
    botId,
    ...(beside && { pilotBeside: true }),
    signal: AbortSignal.timeout(STOP_TIMEOUT_MS),
  };
  try {
    // Checked again right before turning it off.
    const bot = { spaceId, botId };
    const own = await freefallAccess.isBotOwnComputer(deps.prisma, bot, computerId, "docker");
    const request = own
      ? ({ command: "freefall_stop", boot, ...(force && { force }) } as const)
      : ({ command: "freefall_stop", boot, check: true } as const);
    const reply = await deps.sandbox.pageBrowser(computer, request, context);
    if (!FreefallStopReplySchema.safeParse(reply).success) return false;
  } catch {
    return false;
  }
  await deps.prisma.$executeRaw`
    UPDATE secondfire_pilot_burned_starts SET proved_at = now()
    WHERE computer_id = ${computerId} AND boot = ${boot} AND proved_at IS NULL`;
  return true;
}

/** Whether the computer proved that every one of these starts ended. */
export async function turnOffStarts(deps: StopDeps, starts: BurnedStart[], force?: true) {
  const proofs = await Promise.all(starts.map((start) => turnOffStart(deps, start, force)));
  return proofs.every(Boolean);
}

/**
 * Before work uses a computer: each start a Stop burned on it, not yet proved ended, is turned
 * off again, which is safe because no work can use that start. Without the proof the work is
 * refused, and the next try asks again. One indexed read when nothing waits for proof.
 */
export async function turnOffBurnedStarts(deps: StopDeps, computerId: string, force?: true) {
  const starts = await deps.prisma.$queryRaw<BurnedStart[]>`
    SELECT ${burnedColumns} FROM secondfire_pilot_burned_starts b
    WHERE b.computer_id = ${computerId} AND b.proved_at IS NULL`;
  if (starts.length && !(await turnOffStarts(deps, starts, force)))
    throw new PilotStopUnconfirmedError();
}

/** The supervisor's answer when the container a Pilot Stop turned off is no longer there. */
const PILOT_COMPUTER_GONE = "pilot_computer_gone";

/**
 * Read at once: how many starts of the computer Stop ever burned, and the last one it turned
 * off on the computer's own container, as "<container id> <start>". Until that container
 * starts again, it starts as it is, with its files and the settings it already has, and is
 * never replaced for a changed setting.
 */
async function roundState(
  prisma: Pick<PrismaClient, "$queryRaw">,
  computerId: string,
  runId: string | undefined,
) {
  const [state] = await prisma.$queryRaw<
    Array<{ count: number; keep: string | null; status: RunStatus | null }>
  >`
    SELECT
      (SELECT count(*)::int FROM secondfire_pilot_burned_starts
        WHERE computer_id = ${computerId}) AS count,
      (SELECT status FROM runs WHERE id = ${runId ?? null}) AS status,
      (SELECT (b.computer->>'id') || ' ' || b.boot
        FROM secondfire_pilot_burned_starts b
        JOIN computers c ON c.id = b.computer_id AND c."providerRef" = b.computer->>'id'
        WHERE b.computer_id = ${computerId}
        ORDER BY b.created_at DESC LIMIT 1) AS keep`;
  return {
    count: state?.count ?? 0,
    keep: state?.keep ?? undefined,
    ended: Boolean(state?.status && isTerminal(state.status)),
  };
}

/** The start a container is on when it is no longer on the one asked for: "pilot_keep_stale". */
function startSince(error: unknown) {
  return /"error":"pilot_keep_stale","boot":"([^"]+)"/.exec(String(error))?.[1];
}

/** Read at once: how many starts Stop burned, and whether this start is one of them. */
async function burnedSince(
  prisma: Pick<PrismaClient, "$queryRaw">,
  computerId: string,
  boot: string,
) {
  const [state] = await prisma.$queryRaw<Array<{ count: number; burned: boolean }>>`
    SELECT count(*)::int AS count, COALESCE(bool_or(boot = ${boot}), false) AS burned
    FROM secondfire_pilot_burned_starts WHERE computer_id = ${computerId}`;
  return { count: state?.count ?? 0, burned: state?.burned ?? false };
}

/** Whether the run asking for the computer goes on, has ended, or there is no run. */
async function runState(prisma: Pick<PrismaClient, "$queryRaw">, runId: string | undefined) {
  if (!runId) return "none" as const;
  const [run] = await prisma.$queryRaw<Array<{ status: RunStatus }>>`
    SELECT status FROM runs WHERE id = ${runId}`;
  if (!run) return "none" as const;
  return isTerminal(run.status) ? ("ended" as const) : ("live" as const);
}

/** How many starts of the computer Stop ever burned; a burned start is never forgotten. */
const burnedCount = async (db: Pick<PrismaClient, "$queryRaw">, computerId: string) =>
  (
    await db.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM secondfire_pilot_burned_starts
      WHERE computer_id = ${computerId}`
  )[0]?.count ?? 0;

/**
 * Lets work onto a computer in order with Stop, whatever started it: a run, the computer's
 * own wake, a restart, a recovery or an update. Burned starts are turned off first. Once the
 * computer is up, the work is let on under the lock Stop burns starts under: a Stop that
 * burned a start meanwhile sends it round again, so it never runs on a start that Stop turns
 * off; a Stop that commits later stops it with everything else on the computer. No
 * transaction waits for the computer. Only Secondfire installations have Pilot.
 */
export async function admitPilotWork(
  deps: StopDeps,
  computerId: string,
  context: AdapterContext,
  provision: () => Promise<ComputerRef>,
): Promise<ComputerRef> {
  if (!isSecondfirePilot()) return provision();
  // A Stop after this request wins over it: without a run the request ends, and a run goes on
  // only while it is not stopped.
  const arrived = await burnedCount(deps.prisma, computerId);
  // How many starts were burned when the container was found started outside admission: it
  // starts the usual way only while no Stop came since.
  let usualAt: number | undefined;
  for (let start = 1; start <= STARTS; start += 1) {
    const run = await runState(deps.prisma, context.runId);
    if (run === "ended") throw new Error("This run was stopped.");
    await turnOffBurnedStarts(deps, computerId);
    // The run is read with the starts Stop burned: one stopped since is never started for.
    const { count, keep, ended } = await roundState(deps.prisma, computerId, context.runId);
    if (ended) throw new Error("This run was stopped.");
    if (count !== arrived && run === "none") throw new PilotStoppedMeanwhileError();
    context.pilotKeep = usualAt === count ? undefined : keep;
    let computer: ComputerRef;
    try {
      computer = await provision();
    } catch (error) {
      if (String(error).includes(PILOT_COMPUTER_GONE)) throw new PilotComputerGoneError();
      const since = startSince(error);
      if (since === undefined) throw error;
      // A start a later Stop burned is asked for as it is; any other start is the usual one.
      const state = await burnedSince(deps.prisma, computerId, since);
      usualAt = state.burned ? undefined : state.count;
      continue;
    } finally {
      delete context.pilotKeep;
    }
    const now = await deps.prisma.$transaction(async (tx) => {
      await advisoryLock(tx, BOOT_LOCK, computerId);
      return roundState(tx, computerId, context.runId);
    });
    if (now.ended) throw new Error("This run was stopped.");
    if (now.count === count) return computer;
    if (run === "none") throw new PilotStoppedMeanwhileError();
  }
  throw new PilotStopUnconfirmedError();
}

/**
 * Whether a quick reuse of a computer the database calls running could meet a start a Stop
 * burned: one not proved ended, or one burned since the computer last started. Such a
 * computer starts through `provisionComputer`, which lets work on only in order with Stop.
 */
export async function pilotStopTouched(
  prisma: Pick<PrismaClient, "$queryRaw">,
  computerId: string,
) {
  if (!isSecondfirePilot()) return false;
  const touched = await prisma.$queryRaw<unknown[]>`
    SELECT 1 FROM secondfire_pilot_burned_starts b
    JOIN computers c ON c.id = b.computer_id
    WHERE b.computer_id = ${computerId}
      AND (b.proved_at IS NULL OR b.created_at >= COALESCE(c."runningSince", '-infinity'))
    LIMIT 1`;
  return touched.length > 0;
}
