import { randomUUID } from "node:crypto";
import type { AdapterContext, ComputerRef } from "@secondfire/adapter-kit";
import type { Actor, MessageBlock, PilotStop } from "@secondfire/contracts";
import { FreefallBootReplySchema } from "@secondfire/contracts";
import {
  BACKGROUND_HELPER_TRIGGER,
  ClientError,
  isFreefallEnabled,
  isSecondfirePilot,
  SECONDFIRE_FREEFALL_PROPOSED_TOOLS,
} from "@secondfire/core";
import type { PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  endPilotWork,
  freefallAccess,
  Prisma,
  pilotTurnScreens,
  releaseUserControl,
} from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { USER_COMPUTER_ACT_TOOL } from "../../../computers/host/user-computer-tools.js";
import { advisoryLock } from "../../../locks/advisory-lock.js";
import type { BurnedStart, StopDeps } from "./pilot-admission.js";
import { BOOT_LOCK, burnedColumns, STARTS, turnOffStarts } from "./pilot-admission.js";
import { pilotStopNote } from "./pilot-stop-note.js";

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
  /** How this run's person holds the bot's screen, when the Stop came in their own turn at the browser. */
  leaseId?: string;
};
type Deps = StopDeps & { events: Pick<ThreadEvents, "notify" | "publishSpaceChange"> };

const commands = { in: [...SECONDFIRE_FREEFALL_PROPOSED_TOOLS, USER_COMPUTER_ACT_TOOL] };
const NOTHING: PilotStop = { state: "nothing", commandStarted: false };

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

class PilotTurnedOffError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "Pilot was turned off while this task was starting its computer. Start a new task to use the computer again.",
      "secondfire_pilot_off",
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
    // In order with turning Pilot off, which stops every run recorded before it.
    if (!(await freefallAccess.lockPilot(tx, run, "start"))) return "stopped" as const;
    // Any other run here is of a bot in the server lists, which works with Pilot off too.
    const allowed = (await freefallAccess.beganWithPilot(tx, run))
      ? await freefallAccess.pilotOn(tx, { ...run, userId })
      : freefallAccess.enabledForBot(run);
    if (!allowed) return "off" as const;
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
        ${JSON.stringify({ ...computer, listed: true })}::jsonb, ${boot})
      ON CONFLICT (run_id) DO UPDATE SET computer_id = EXCLUDED.computer_id,
        computer = EXCLUDED.computer - 'listed', boot = EXCLUDED.boot
      WHERE secondfire_pilot_runs.boot = ''`;
    return "recorded" as const;
  });
}

/**
 * The run's computer. A Pilot run on a private Docker computer of its bot alone records the
 * start it began on and names it in every later request, so none reaches the computer once
 * Stop turned it off. It stays a Pilot run until it ends, even after the list changed: when
 * it resumes, it asks only for that start and never starts the computer again. A start Stop
 * burned is never used again: `provision` lets work on only in order with Stop.
 */
export async function pilotComputer(
  deps: StopDeps & { events?: Pick<ThreadEvents, "publishSpaceChange"> },
  run: { id: string; spaceId: string; userId: string | null; botId: string },
  computerId: string,
  context: AdapterContext,
  provision: () => Promise<ComputerRef>,
): Promise<ComputerRef> {
  const { id, spaceId, userId } = run;
  const [kept] = await deps.prisma.$queryRaw<Array<{ boot: string }>>`
    SELECT boot FROM secondfire_pilot_runs WHERE run_id = ${id} AND boot <> ''`;
  if (kept) {
    context.pilotBoot = kept.boot;
    return provision().catch((error: unknown) => {
      throw String(error).includes(PILOT_COMPUTER_STOPPED)
        ? new PilotComputerStoppedError()
        : error;
    });
  }
  if (!userId || !(await freefallAccess.underPilot(deps.prisma, run))) return provision();
  if (!(await freefallAccess.isBotOwnComputer(deps.prisma, run, computerId, "docker")))
    return provision();
  for (let start = 1; start <= STARTS; start += 1) {
    const computer = await provision();
    const reply = await deps.sandbox.pageBrowser?.(computer, { command: "freefall_boot" }, context);
    const boot = FreefallBootReplySchema.safeParse(reply).data?.boot;
    // Turned off right after it started: start it again.
    if (!boot) continue;
    const recorded = await recordStart(deps.prisma, run, userId, computerId, computer, boot);
    if (recorded === "stopped") throw new Error("This run was stopped.");
    if (recorded === "off") throw new PilotTurnedOffError();
    if (recorded === "recorded") {
      await deps.events?.publishSpaceChange?.(spaceId, "runs");
      context.pilotBoot = boot;
      return computer;
    }
    // A Stop burned this start meanwhile: the next start turns it off first.
  }
  throw new Error("The computer did not report when it started.");
}

/** The bot's work in one chat that ends as Pilot is turned off, helpers included. */
export type PilotStopScope = { botId: string; runIds: string[] };

/** What a Stop may reach: its chat, the bots it stops now, and its helper or routine run. */
type PilotStopRequest = {
  spaceId: string;
  threadId: string;
  stopId?: string;
  /** For a group, its members are read again under the chat's lock, as removal takes it. */
  group: boolean;
  botIds: string[];
  onlyUserId?: string;
  scope?: string | { runId: string } | PilotStopScope;
};

/** A Stop's reach, from what it stops. */
export function pilotStopRequest(
  actor: Pick<Actor, "spaceId">,
  target:
    | { kind: "bot"; botId: string; threadId: string; onlyUserId?: string }
    | { kind: "group"; memberBotIds: string[]; threadId: string },
  scope: PilotStopRequest["scope"],
  stopId: string | undefined,
): PilotStopRequest {
  const bot = target.kind === "bot";
  return {
    spaceId: actor.spaceId,
    threadId: target.threadId,
    stopId,
    group: !bot,
    botIds: bot ? [target.botId] : target.memberBotIds,
    onlyUserId: bot ? target.onlyUserId : undefined,
    scope,
  };
}

/**
 * A Stop without an id, such as a second press after a lost reply: this chat's earlier
 * requests that a computer has not confirmed, for the bots it stops now, the person's own
 * runs when it stops only those, and its helper or routine run when it names one. A run
 * whose record is gone is left out when the Stop is limited. A group's members are read here,
 * under the chat's lock that removing a member takes too, so a bot that left is never reached.
 */
async function unconfirmedTargets(tx: Prisma.TransactionClient, request: PilotStopRequest) {
  const { spaceId, threadId, group, botIds, onlyUserId, scope } = request;
  const helper = typeof scope === "string" ? scope : null;
  const only =
    typeof scope === "object" ? ("runIds" in scope ? scope.runIds : [scope.runId]) : null;
  return tx.$queryRaw<PilotTarget[]>`
    SELECT s.thread_id AS "threadId", s.stop_id AS "stopId", s.run_id AS "runId",
      s.bot_id AS "botId", s.user_id AS "userId", s.computer_id AS "computerId", s.computer,
      s.boot, s.command_started AS started, s.device, s.effect_ids AS "effectIds"
    FROM secondfire_pilot_stop_runs s
    LEFT JOIN runs r ON r.id = s.run_id
    WHERE s.space_id = ${spaceId} AND s.thread_id = ${threadId} AND s.state <> 'stopped'
      AND (${group} OR s.bot_id = ANY(${botIds}::text[]))
      AND (NOT ${group} OR s.bot_id IN (
        SELECT m."botId" FROM chat_group_members m
        JOIN threads t ON t."groupId" = m."groupId" WHERE t.id = ${threadId}))
      AND (${onlyUserId ?? null}::text IS NULL OR r."userId" = ${onlyUserId ?? null})
      AND (${helper}::text IS NULL
        OR (r."sourceMessageId" = ${helper} AND r.trigger = ${BACKGROUND_HELPER_TRIGGER}))
      AND (${only}::text[] IS NULL OR s.run_id = ANY(${only}::text[]))`;
}

/**
 * In the Stop transaction: record the request, even one that finds nothing, so the same id
 * never stops later work. Then revoke the stopped Pilot runs' short permissions, cancel their
 * approved commands that never started, and mark the computer start each began on, which no
 * work uses again. A command already claimed, or whose outcome is unknown, is reported. A
 * Stop without an id also asks again what this chat's earlier Stops left unconfirmed.
 */
export async function revokePilotWork(
  tx: Prisma.TransactionClient,
  request: PilotStopRequest,
  runs: Run[],
) {
  const { spaceId, threadId } = request;
  const ids = runs.map((run) => run.id);
  // An empty boot: the run began as a Pilot run and has used no computer yet.
  const began = ids.length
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
  const registered = began.filter((row) => row.boot);
  // A run that started as a Pilot run stays one, even after the list or the switch changed.
  const pilot = runs.filter(
    (run) => began.some((row) => row.runId === run.id) || freefallAccess.enabledForBot(run),
  );
  const retried =
    request.stopId || !isSecondfirePilot() ? [] : await unconfirmedTargets(tx, request);
  // With Pilot off, a Stop that finds no run born with Pilot writes nothing; a run born with
  // Pilot is still stopped as one.
  if (!pilot.length && !isFreefallEnabled()) return retried;
  // A client's id is kept, so the same request never stops later work.
  const stopId = request.stopId ?? (pilot.length ? randomUUID() : undefined);
  if (stopId)
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_stops (thread_id, stop_id, space_id)
      VALUES (${threadId}, ${stopId}, ${spaceId})
      ON CONFLICT DO NOTHING`;
  const pilotIds = pilot.map((run) => run.id);
  if (!stopId || !pilotIds.length) return retried;
  await tx.$executeRaw`DELETE FROM secondfire_freefall_temporary WHERE run_id = ANY(${pilotIds})`;
  await endPilotWork(tx, pilotIds);
  const held = await pilotTurnScreens(tx, pilotIds);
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
    const leaseId = held.find((item) => item.runId === run.id)?.leaseId;
    if (row) targets.push({ ...base, ...row, device: false, effectIds: [], leaseId });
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
      VALUES (${row.computerId}, ${row.boot}, ${spaceId}, ${row.botId}, ${row.userId},
        ${JSON.stringify(row.computer)}::jsonb)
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
  return [...targets, ...retried];
}

/** Right after the runs stopped, alongside their teardown: the starts not yet proved ended. */
export async function stopPilotComputers(deps: StopDeps, pilot: PilotTarget[]) {
  const asked = pilot.filter((target) => target.boot && target.computer);
  if (!asked.length) return;
  const starts = await deps.prisma.$queryRaw<BurnedStart[]>`
    SELECT ${burnedColumns} FROM secondfire_pilot_burned_starts b
    JOIN unnest(${asked.map((target) => target.computerId)}::text[],
      ${asked.map((target) => target.boot)}::text[]) AS t(computer_id, boot)
      ON t.computer_id = b.computer_id AND t.boot = b.boot
    WHERE b.proved_at IS NULL`;
  await turnOffStarts(deps, starts);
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
 * A request's outcome, read back after its computers were asked. A computer is stopped only
 * once it recorded its proof that the start ended; a start whose record is gone, with its
 * space, stays unconfirmed. A recorded "stopped" never goes back.
 */
async function settle(deps: Deps, request: { threadId: string; stopId: string }) {
  const { threadId, stopId } = request;
  await deps.prisma.$executeRaw`
    UPDATE secondfire_pilot_stop_runs s
    SET state = CASE WHEN EXISTS (
        SELECT 1 FROM secondfire_pilot_burned_starts b
        WHERE b.computer_id = s.computer_id AND b.boot = s.boot AND b.proved_at IS NOT NULL)
      THEN 'stopped' ELSE 'unconfirmed' END,
      updated_at = now()
    WHERE s.thread_id = ${threadId} AND s.stop_id = ${stopId} AND NOT s.device
      AND s.state <> 'stopped'`;
  await deps.prisma.$executeRaw`
    ${settleDevices}
    WHERE s.thread_id = ${threadId} AND s.stop_id = ${stopId} AND s.device AND s.state <> 'stopped'`;
}

/**
 * The person held the bot's screen only to use Pilot's browser, which a Stop ended: the bot has its screen back. In
 * a transaction of its own, since a release locks the computer before the chat and a Stop the other way round.
 */
async function endHeldTurns(deps: Deps, spaceId: string, pilot: PilotTarget[]) {
  for (const { computerId, botId, leaseId } of pilot) {
    if (!leaseId) continue;
    const released = { spaceId, computerId, botId, leaseId, reason: "skipped" as const };
    if (!(await releaseUserControl(deps.prisma, released))) continue;
    const thread = await deps.prisma.thread.findUnique({ where: { botId } });
    if (thread) await deps.events.notify(thread.id, thread.nextEventSeq - 1);
  }
}

/**
 * After teardown: the outcome for every computer this Stop asked, recorded so a repeated
 * request reads it again. A target whose record went with its chat stays unconfirmed. A
 * Stop that found nothing answers so, without asking any computer. A Stop sent as a message
 * says so in the chat only now.
 */
export async function finishPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  request: { threadId: string },
  pilot: PilotTarget[],
  note?: { botId: string },
): Promise<PilotStop | undefined> {
  // With Pilot off, a Stop that found no Pilot work answers as it did before Pilot.
  if (!pilot.length) return isFreefallEnabled() ? NOTHING : undefined;
  const requests = new Map(pilot.map((target) => [`${target.threadId} ${target.stopId}`, target]));
  for (const target of requests.values()) await settle(deps, target);
  await bestEffort("free the screen after a Stop", endHeldTurns(deps, actor.spaceId, pilot));
  await deps.events.publishSpaceChange?.(actor.spaceId, "runs");
  const rows = await deps.prisma.$queryRaw<
    Array<Outcome & { stopId: string; runId: string; computerId: string }>
  >`
    SELECT s.stop_id AS "stopId", s.run_id AS "runId", s.computer_id AS "computerId", s.state,
      s.command_started AS started
    FROM secondfire_pilot_stop_runs s
    WHERE s.thread_id = ANY(${[...new Set(pilot.map((target) => target.threadId))]}::text[])
      AND s.stop_id = ANY(${[...new Set(pilot.map((target) => target.stopId))]}::text[])`;
  const outcome = outcomeOf(
    pilot.map(
      (target) =>
        rows.find(
          (row) =>
            row.stopId === target.stopId &&
            row.runId === target.runId &&
            row.computerId === target.computerId,
        ) ?? { state: "unconfirmed", started: target.started },
    ),
  );
  if (note) await postNote(deps, actor, request.threadId, note.botId, outcome);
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
 * the computer has not proved ended. A request that found nothing answers so.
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
    WHERE s.space_id = ${actor.spaceId} AND s.thread_id = ${threadId} AND s.stop_id = ${stopId}
      AND b.proved_at IS NULL`;
  await turnOffStarts(deps, burned);
  await settle(deps, { threadId, stopId });
  return outcomeOf(
    await deps.prisma.$queryRaw<Outcome[]>`
      SELECT state, command_started AS started FROM secondfire_pilot_stop_runs
      WHERE thread_id = ${threadId} AND stop_id = ${stopId}`,
  );
}

/** How a Stop whose answer was lost ended; null when it never arrived. It stops nothing new. */
export async function findPilotStop(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  threadId: string,
  stopId: string,
) {
  const [seen] = await deps.prisma.$queryRaw<unknown[]>`
    SELECT 1 FROM secondfire_pilot_stops
    WHERE space_id = ${actor.spaceId} AND thread_id = ${threadId} AND stop_id = ${stopId}`;
  return seen ? repeatedPilotStop(deps, actor, threadId, stopId) : null;
}

async function postNote(
  deps: Deps,
  actor: Pick<Actor, "spaceId" | "userId">,
  threadId: string,
  botId: string,
  outcome: PilotStop,
) {
  const text = await pilotStopNote(deps.prisma, actor.userId, outcome);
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
