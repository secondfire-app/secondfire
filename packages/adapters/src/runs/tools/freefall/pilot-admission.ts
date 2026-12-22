import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import { FreefallStopReplySchema } from "@rakazo/contracts";
import { ClientError, isSecondfirePilot } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { freefallAccess, Prisma } from "@rakazo/db";
import { advisoryLock } from "../../../locks/advisory-lock.js";

/** A computer start Stop burned: no work uses it again until the computer proves it ended. */
export type BurnedStart = {
  computerId: string;
  boot: string;
  spaceId: string;
  botId: string;
  userId: string;
  computer: ComputerRef;
};
export type StopDeps = { prisma: PrismaClient; sandbox: Pick<SandboxProvider, "pageBrowser"> };

/** Stop burns a computer start under this lock; work is let onto the computer under it too. */
export const BOOT_LOCK = "secondfire-pilot-boot";
/** Starts of the computer work tries before it gives up. */
export const STARTS = 3;
const STOP_TIMEOUT_MS = 20_000;

export const burnedColumns = Prisma.sql`b.computer_id AS "computerId", b.boot,
  b.space_id AS "spaceId", b.bot_id AS "botId", b.user_id AS "userId", b.computer`;

class PilotStopUnconfirmedError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "The computer has not confirmed an earlier Stop, so nothing new was started on it. Try again in a moment; if it keeps happening, check the computer.",
      "secondfire_pilot_stop_unconfirmed",
    );
  }
}

class PilotComputerGoneError extends ClientError {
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
 * Nothing but that proof settles the start.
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
    const own = await freefallAccess.isPrivateComputer(deps.prisma, owner, computerId, "docker");
    const request = own
      ? ({ command: "freefall_stop", boot } as const)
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
export async function turnOffStarts(deps: StopDeps, starts: BurnedStart[]) {
  const proofs = await Promise.all(starts.map((start) => turnOffStart(deps, start)));
  return proofs.every(Boolean);
}

/**
 * Before work uses a computer: each start a Stop burned on it, not yet proved ended, is turned
 * off again, which is safe because no work can use that start. Without the proof the work is
 * refused, and the next try asks again. One indexed read when nothing waits for proof.
 */
async function turnOffBurnedStarts(deps: StopDeps, computerId: string) {
  const starts = await deps.prisma.$queryRaw<BurnedStart[]>`
    SELECT ${burnedColumns} FROM secondfire_pilot_burned_starts b
    WHERE b.computer_id = ${computerId} AND b.proved_at IS NULL`;
  if (starts.length && !(await turnOffStarts(deps, starts))) throw new PilotStopUnconfirmedError();
}

/** The supervisor's answer when the container a Pilot Stop turned off is no longer there. */
const PILOT_COMPUTER_GONE = "pilot_computer_gone";

/**
 * The last start a Pilot Stop turned off on the computer's own container, as
 * "<container id> <start>". Until that container starts again, it starts as it is, with its
 * files and the settings it already has, and is never replaced for a changed setting.
 */
async function keptStart(prisma: Pick<PrismaClient, "$queryRaw">, computerId: string) {
  const [kept] = await prisma.$queryRaw<Array<{ keep: string }>>`
    SELECT (b.computer->>'id') || ' ' || b.boot AS keep
    FROM secondfire_pilot_burned_starts b
    JOIN computers c ON c.id = b.computer_id AND c."providerRef" = b.computer->>'id'
    WHERE b.computer_id = ${computerId}
    ORDER BY b.created_at DESC LIMIT 1`;
  return kept?.keep;
}

/** The start a container is on when it is no longer on the one asked for: "pilot_keep_stale". */
function startSince(error: unknown) {
  return /"error":"pilot_keep_stale","boot":"([^"]+)"/.exec(String(error))?.[1];
}

const isBurned = async (
  prisma: Pick<PrismaClient, "$queryRaw">,
  computerId: string,
  boot: string,
) =>
  (
    await prisma.$queryRaw<unknown[]>`
      SELECT 1 FROM secondfire_pilot_burned_starts
      WHERE computer_id = ${computerId} AND boot = ${boot}`
  ).length > 0;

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
  // Set once the container started since the last Stop outside this admission: it starts the
  // usual way from then on.
  let usual = false;
  for (let start = 1; start <= STARTS; start += 1) {
    const burned = await burnedCount(deps.prisma, computerId);
    await turnOffBurnedStarts(deps, computerId);
    context.pilotKeep = usual ? undefined : await keptStart(deps.prisma, computerId);
    let computer: ComputerRef;
    try {
      computer = await provision();
    } catch (error) {
      if (String(error).includes(PILOT_COMPUTER_GONE)) throw new PilotComputerGoneError();
      const since = startSince(error);
      if (since === undefined) throw error;
      // A start a later Stop burned is asked for as it is; any other start is the usual one.
      usual = !(await isBurned(deps.prisma, computerId, since));
      continue;
    } finally {
      delete context.pilotKeep;
    }
    const now = await deps.prisma.$transaction(async (tx) => {
      await advisoryLock(tx, BOOT_LOCK, computerId);
      return burnedCount(tx, computerId);
    });
    if (now === burned) return computer;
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
