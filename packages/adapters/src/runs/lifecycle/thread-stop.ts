import type { SandboxProvider } from "@secondfire/adapter-kit";
import type { Actor, MessageBlock } from "@secondfire/contracts";
import {
  BACKGROUND_HELPER_TRIGGER,
  parseMessagingCommand,
  runStatusSources,
} from "@secondfire/core";
import type { Prisma, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  appendEventInTransaction,
  cancelRunsInTransaction,
  clearEndedRunState,
  conversationRunsWhere,
  createThreadMessageInTransaction,
  expireComputerExecutionLeases,
  THREAD_LOCK_TRANSACTION_OPTIONS,
  transientRunEventsWhere,
} from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import { screenLeaseIdForRun } from "../../computers/computer-execution-lease.js";
import { cancelComputerRunWork } from "../../computers/computer-idle.js";
import { toComputerRef } from "../../computers/screens/computer-support.js";
import { returnHelperOutcome } from "../../tasks/background-helpers.js";
import type { PilotStopScope } from "../tools/freefall/pilot-stop.js"; // SECONDFIRE: freefall-engine
import {
  finishPilotStop,
  pilotStopRequest,
  repeatedPilotStop,
  revokePilotWork,
  stopPilotComputers,
  unlessRepeated,
} from "../tools/freefall/pilot-stop.js"; // SECONDFIRE: freefall-engine

type StopTarget =
  | { kind: "bot"; botId: string; threadId: string; onlyUserId?: string } // SECONDFIRE: continuous-voice
  | { kind: "group"; memberBotIds: string[]; threadId: string };

/** A bare "stop" or "stop now" with nothing attached: the owner's Stop, sent as text. */
export function isStopMessage(input: {
  text?: string;
  artifactIds?: string[];
  pointSources?: readonly unknown[];
}) {
  return (
    !input.artifactIds?.length &&
    !input.pointSources?.length &&
    parseMessagingCommand(input.text ?? "") === "stop"
  );
}

export const STOPPED_BY_MESSAGE_NOTE = "Stopped. Anything already done stays done.";

export function stoppedRoutineNote(routineName: string) {
  return `Stopped the routine "${routineName}".`;
}

/** A helper card's message, or the specific run selected in the routines list or on Home. */
// SECONDFIRE: look
type StopScope = string | { routineId?: string; runId: string } | PilotStopScope; // SECONDFIRE: freefall-engine

const stopRunSelect = {
  id: true,
  taskId: true,
  botId: true,
  userId: true,
  spaceId: true,
  threadId: true,
  trigger: true,
  sourceMessageId: true,
  routineId: true,
  routine: { select: { name: true } },
} as const;

export async function stopThreadRuns(
  deps: {
    prisma: PrismaClient;
    sandbox: SandboxProvider;
    events: ThreadEvents;
  },
  actor: Actor,
  target: StopTarget,
  scope?: StopScope,
  stopId?: string, // SECONDFIRE: freefall-engine
) {
  const stop = await deps.prisma.$transaction(
    // SECONDFIRE: freefall-engine
    unlessRepeated(
      actor.spaceId,
      target.threadId,
      stopId,
      // SECONDFIRE: continuous-voice
      cancelThreadRuns(
        actor,
        target,
        target.kind === "bot" && target.onlyUserId ? target : undefined,
        scope,
        stopId, // SECONDFIRE: freefall-engine
      ),
    ),
    THREAD_LOCK_TRANSACTION_OPTIONS,
  );
  if (!stop) return repeatedPilotStop(deps, actor, target.threadId, stopId as string); // SECONDFIRE: freefall-engine
  return finishThreadStop(deps, actor, target, stop); // SECONDFIRE: freefall-engine
}

/**
 * Stop's database half, run in the caller's transaction: cancels the thread's active runs, and
 * the background helpers it started, and clears its pending steering under the thread lock.
 * `note` says so in the chat when anything was cancelled. A scope limits Stop to the named
 * helper or routine run. Call finishThreadStop after commit.
 */
export function cancelThreadRuns(
  actor: Pick<Actor, "spaceId">,
  target: StopTarget,
  note?: { botId: string },
  scope?: StopScope,
  stopId?: string, // SECONDFIRE: freefall-engine
) {
  // Background helpers this chat started work in threads of their own.
  const helpers = {
    trigger: BACKGROUND_HELPER_TRIGGER,
    sourceMessage: { threadId: target.threadId },
  };
  // SECONDFIRE: continuous-voice
  const caller = target.kind === "bot" && target.onlyUserId ? { userId: target.onlyUserId } : {};
  const helperMessageId = typeof scope === "string" ? scope : undefined;
  const pilotRuns = typeof scope === "object" && "botId" in scope ? scope : undefined; // SECONDFIRE: freefall-engine
  const selectedRun = typeof scope === "object" && "runId" in scope ? scope : undefined; // SECONDFIRE: look
  const work = helperMessageId
    ? { ...helpers, sourceMessageId: helperMessageId }
    : selectedRun
      ? {
          spaceId: actor.spaceId,
          threadId: target.threadId,
          id: selectedRun.runId, // SECONDFIRE: look
          ...(selectedRun.routineId && { routineId: selectedRun.routineId }),
        }
      : pilotRuns // SECONDFIRE: freefall-engine
        ? { spaceId: actor.spaceId, botId: pilotRuns.botId, id: { in: pilotRuns.runIds } }
        : conversationRunsWhere(target.threadId);
  return async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM threads WHERE id = ${target.threadId} FOR UPDATE`;
    const where = { ...work, ...caller, status: runStatusSources("cancelled") }; // SECONDFIRE: continuous-voice
    const stoppedAt = new Date();
    const cancelled = selectedRun // SECONDFIRE: look
      ? await cancelRunsInTransaction(
          tx,
          await tx.run.findMany({ where, select: stopRunSelect }),
          stoppedAt,
        )
      : await tx.run.updateManyAndReturn({
          where,
          data: { status: "cancelled", completedAt: stoppedAt },
          select: stopRunSelect,
        });
    const ids = cancelled.map((run) => run.id);
    if (!selectedRun) await clearEndedRunState(tx, ids); // SECONDFIRE: look
    // SECONDFIRE: freefall-engine
    if (!scope || pilotRuns) {
      await tx.steeringMessage.deleteMany({
        where: {
          ...caller, // SECONDFIRE: continuous-voice
          botId: { in: target.kind === "bot" ? [target.botId] : target.memberBotIds },
          message: { threadId: target.threadId },
        },
      });
    }
    // Snapshot teardown coordinates before commit. Once cancellation becomes
    // visible, a worker can release its lease immediately; a later lookup would
    // then miss the sandbox work this request must stop.
    const leases = ids.length
      ? await tx.computerExecutionLease.findMany({
          where: { runId: { in: ids } },
          select: { computerId: true, botId: true, runId: true, fence: true },
        })
      : [];
    const computers = leases.length
      ? await tx.computer.findMany({
          where: { id: { in: [...new Set(leases.map((lease) => lease.computerId))] } },
          select: { id: true, homeKey: true, kind: true, providerRef: true },
        })
      : [];
    const request = pilotStopRequest(actor, target, scope, stopId); // SECONDFIRE: freefall-engine
    const pilot = await revokePilotWork(tx, request, cancelled); // SECONDFIRE: freefall-engine
    // One terminal event per cancelled run, in the same commit as the status
    // flip and the progress purge below. Other clients learn the run ended, and
    // the fresh seq keeps max(seq) above every deleted progress row so a client
    // whose cursor pointed at one never discards later refreshes as stale.
    // Not for a helper in a thread of its own: in the chat it would read as the bot stopping,
    // and the helper's card update tells the chat instead.
    let eventSeq: number | null = null;
    for (const run of cancelled) {
      if (run.threadId !== target.threadId) continue;
      const event = await appendEventInTransaction(tx, {
        spaceId: actor.spaceId,
        threadId: target.threadId,
        botId: run.botId,
        type: "run.cancelled",
        runId: run.id,
        payload: {},
      });
      eventSeq = event.seq;
    }
    const named = (run: (typeof cancelled)[number]) =>
      run.trigger === "routine" && run.routine && run.routineId ? run.routine.name : undefined;
    const routineNotes = [
      ...new Map(
        cancelled.flatMap((run) => {
          const name = named(run);
          return name
            ? [[run.routineId, { botId: run.botId, text: stoppedRoutineNote(name) }] as const]
            : [];
        }),
      ).values(),
    ];
    const notes = [
      ...routineNotes,
      // SECONDFIRE: freefall-engine
      ...(note && !pilot.length && cancelled.some((run) => !named(run))
        ? [{ botId: note.botId, text: STOPPED_BY_MESSAGE_NOTE }]
        : []),
    ];
    for (const { botId, text } of notes) {
      const blocks: MessageBlock[] = [{ kind: "meta", text }];
      const message = await createThreadMessageInTransaction(tx, {
        threadId: target.threadId,
        role: "system",
        blocks,
        botId,
      });
      const event = await appendEventInTransaction(tx, {
        spaceId: actor.spaceId,
        threadId: target.threadId,
        botId,
        type: "thread.message.created",
        payload: { messageId: message.id, role: "system", blocks },
      });
      eventSeq = event.seq;
    }
    if (ids.length) {
      await tx.event.deleteMany({
        where: {
          ...transientRunEventsWhere(),
          runId: { in: ids },
        },
      });
    }
    return {
      runIds: ids,
      pilot, // SECONDFIRE: freefall-engine
      pilotNote: pilot.length ? note : undefined, // SECONDFIRE: freefall-engine
      computers,
      leases,
      eventSeq,
      stoppedHelpers: cancelled.filter((run) => run.trigger === BACKGROUND_HELPER_TRIGGER),
    };
  };
}

/** Stop's after-commit half: wakes subscribers, settles stopped helpers' cards, and tears down the cancelled runs' computer work. */
export async function finishThreadStop(
  deps: {
    prisma: PrismaClient;
    sandbox: SandboxProvider;
    events: Pick<ThreadEvents, "notify" | "publishSpaceChange">;
  },
  actor: Pick<Actor, "spaceId" | "userId">,
  target: { threadId: string },
  {
    runIds,
    pilot, // SECONDFIRE: freefall-engine
    pilotNote, // SECONDFIRE: freefall-engine
    computers,
    leases,
    eventSeq,
    stoppedHelpers,
  }: Awaited<ReturnType<ReturnType<typeof cancelThreadRuns>>>,
) {
  if (eventSeq !== null) {
    // The events are durable; subscribers refetch from their persisted cursor.
    await deps.events.notify(target.threadId, eventSeq);
  }
  if (runIds.length > 0) await deps.events.publishSpaceChange?.(actor.spaceId, "runs");
  for (const helper of stoppedHelpers) {
    await returnHelperOutcome(deps, helper, { status: "stopped", text: "" }).catch((error) => {
      getLogger().error("stopped helper card", error);
    });
  }
  // Keep the DB lease until after teardown so a replacement run cannot claim the
  // screen while we still need the cancelled run's screenLeaseId to release it.
  const computerById = new Map(computers.map((computer) => [computer.id, computer]));
  const teardownTargets: Array<{
    computer: (typeof computers)[number];
    botId: string;
    runId: string;
    lease: (typeof leases)[number];
  }> = [];
  const seenTargets = new Set<string>();
  for (const lease of leases) {
    const computer = computerById.get(lease.computerId);
    if (!computer) continue;
    const key = `${computer.id}:${lease.runId}`;
    if (seenTargets.has(key)) continue;
    seenTargets.add(key);
    teardownTargets.push({
      computer,
      botId: lease.botId,
      runId: lease.runId,
      lease,
    });
  }
  const pilotStopped = stopPilotComputers(deps, pilot); // SECONDFIRE: freefall-engine
  await Promise.all(
    teardownTargets.map(async ({ computer, botId, runId, lease }) => {
      if (!computer.providerRef) return;
      const context = {
        operationId: "stop",
        traceId: "stop",
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId,
        runId,
        screenLeaseId: screenLeaseIdForRun(lease, runId),
        cancelRunWork: true,
        signal: new AbortController().signal,
      };
      const ref = toComputerRef(computer);
      await cancelComputerRunWork(deps.sandbox, ref, computer.id, runId, context);
      await deps.sandbox.releaseScreen?.(ref, context).catch(() => undefined);
    }),
  );
  await expireComputerExecutionLeases(deps.prisma, { runId: { in: runIds } });
  await pilotStopped; // SECONDFIRE: freefall-engine
  return finishPilotStop(deps, actor, target, pilot, pilotNote); // SECONDFIRE: freefall-engine
}
