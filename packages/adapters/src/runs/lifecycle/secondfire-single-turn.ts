import { BACKGROUND_HELPER_TRIGGER, QUEUE_HOLDING_RUN_STATUSES } from "@secondfire/core";
import type { Prisma, PrismaClient, Run } from "@secondfire/db";
import { HOLDS_CHAT, privateBotThreadFor, privateWaitingInputBlocker } from "@secondfire/db";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { wakeRun } from "../wakeups/wake-run.js";

/** Backup wait interval for a private-chat run waiting for the active turn to release. */
const PRIVATE_CHAT_WAIT_MS = 5 * 60_000;

/** Whether this run participates in private-chat single-turn execution serialization. */
export function participatesInSingleTurnChat(run: {
  trigger: string;
  routine?: { inChat: boolean } | null;
}): boolean {
  if (run.trigger === BACKGROUND_HELPER_TRIGGER) return false;
  return !(run.trigger === "routine" && run.routine && !run.routine.inChat);
}

function isExpiredLeaseRun(
  run: { status: string; leaseExpiresAt?: Date | null },
  now: Date,
): boolean {
  return (
    (run.status === "running" || run.status === "leased") &&
    Boolean(run.leaseExpiresAt && run.leaseExpiresAt <= now)
  );
}

/**
 * Matches another in-chat run of the same bot currently holding a live execution lease in this
 * thread. Expired leases (`leaseExpiresAt <= now`) are ignored so crash recovery cannot deadlock
 * even if two legacy runs died while running.
 */
function liveInChatPeerWhere(run: { id: string; botId: string }, now: Date): Prisma.RunWhereInput {
  return {
    id: { not: run.id },
    botId: run.botId,
    ...HOLDS_CHAT,
    status: { in: ["leased", "running"] },
    OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { gt: now } }],
  };
}

/** NULL-safe negation of `privateBotThreadFor(botId)` so SQL three-valued logic never drops rows. */
function notPrivateBotThreadFor(botId: string): Prisma.ThreadWhereInput {
  return {
    OR: [
      { groupId: { not: null } },
      { helperBotId: { not: null } },
      { externalConversationId: { not: null } },
      {
        AND: [
          { OR: [{ botId: null }, { botId: { not: botId } }] },
          { OR: [{ memberBotId: null }, { memberBotId: { not: botId } }] },
        ],
      },
    ],
  };
}

/**
 * Atomic claim guard for private bot chats: at most one in-chat run of a bot may be leased or
 * running at a time (including resumed waiting_input runs and follow_up/user/helper_result turns).
 * Group chats, helper threads, team chats, and inChat=false routines are unaffected.
 */
export function privateChatClaimGate(
  run: { id: string; botId: string; trigger: string },
  now: Date,
): Prisma.RunWhereInput | undefined {
  if (run.trigger === BACKGROUND_HELPER_TRIGGER) return undefined;
  const noLivePeer: Prisma.RunWhereInput = {
    thread: { runs: { none: liveInChatPeerWhere(run, now) } },
  };
  const clause: Prisma.RunWhereInput = {
    OR: [{ thread: notPrivateBotThreadFor(run.botId) }, noLivePeer],
  };
  if (run.trigger !== "routine") return clause;
  return { OR: [{ routine: { is: { inChat: false } } }, clause] };
}

/**
 * Composes the upstream chat-busy predicate with a bounded `waitMs` wait behind an open
 * `waiting_input` card in a private bot chat. Stops blocking once either this queued run has
 * waited `waitMs` OR the open `waiting_input` card has been unanswered for `waitMs` (so
 * unanswered questions — including days-old cards already present on deploy — never stall
 * `bot_message`, `inChat` routines, or follow-ups, and work across restarts with no migration).
 */
export function withPrivateChatWaitingInput(
  run: { id: string; botId: string; createdAt?: Date | null; userId?: string },
  now: Date,
  upstreamBusy: Prisma.RunWhereInput,
  waitMs: number,
): Prisma.RunWhereInput {
  if (run.createdAt && now.getTime() - run.createdAt.getTime() >= waitMs) return upstreamBusy;
  const waitingInput: Prisma.RunWhereInput = {
    id: { not: run.id },
    ...privateWaitingInputBlocker(run.botId, run.userId, {
      since: new Date(now.getTime() - waitMs),
    }),
  };
  return { OR: [upstreamBusy, waitingInput] };
}

/**
 * Earliest wake time for a chat-waiting run held behind a fresh `waiting_input` card: wakes right
 * when the card's `waitMs` window expires if no active queue-holding run is also busy.
 */
export async function privateChatWaitDeadline(
  prisma: PrismaClient,
  run: { id: string; botId: string; threadId: string; userId?: string },
  now: Date,
  waitEnds: Date,
  waitMs: number,
): Promise<Date> {
  if (now >= waitEnds) return new Date(now.getTime() + waitMs);
  const queueBusy = await prisma.run.findFirst({
    where: {
      id: { not: run.id },
      threadId: run.threadId,
      botId: run.botId,
      ...HOLDS_CHAT,
      status: { in: [...QUEUE_HOLDING_RUN_STATUSES] },
    },
    select: { id: true },
  });
  if (queueBusy) return waitEnds;
  const newestWait = await prisma.run.findFirst({
    where: {
      id: { not: run.id },
      threadId: run.threadId,
      ...privateWaitingInputBlocker(run.botId, run.userId, {
        since: new Date(now.getTime() - waitMs),
      }),
    },
    orderBy: { updatedAt: "desc" },
    select: { updatedAt: true },
  });
  if (!newestWait) return waitEnds;
  const waitExpiresAt = new Date(newestWait.updatedAt.getTime() + waitMs);
  return waitExpiresAt < waitEnds ? waitExpiresAt : waitEnds;
}

/**
 * Holds a resumed, conversational, or crash-recovered (expired-lease) run that lost claimRun
 * because another in-chat run is currently executing in the same private bot chat. Sets a backup
 * wake and double-checks so a concurrent release never strands it.
 */
export async function holdPrivateChatRun(
  deps: ExecutorDeps,
  run: {
    id: string;
    botId: string;
    threadId: string;
    trigger: string;
    status: string;
    checkpoint?: string | null;
    wakeAt: Date | null;
    leaseExpiresAt?: Date | null;
    routine?: { inChat: boolean } | null;
  },
): Promise<void> {
  const now = new Date();
  const recoverable = run.status === "queued" || isExpiredLeaseRun(run, now);
  if (!recoverable || !participatesInSingleTurnChat(run) || run.checkpoint === "quota") return;
  if (run.status === "queued" && run.wakeAt && run.wakeAt > now) return;
  const current = await deps.prisma.run.findUnique({
    where: { id: run.id },
    select: {
      status: true,
      checkpoint: true,
      leaseExpiresAt: true,
      routine: { select: { inChat: true } },
      thread: {
        select: {
          groupId: true,
          helperBotId: true,
          externalConversationId: true,
          botId: true,
          memberBotId: true,
        },
      },
    },
  });
  const thread = current?.thread;
  if (
    !current ||
    !(current.status === "queued" || isExpiredLeaseRun(current, now)) ||
    current.checkpoint === "quota" ||
    (current.routine && !current.routine.inChat) ||
    !thread
  )
    return;
  const isPrivate =
    thread.groupId === null &&
    thread.helperBotId === null &&
    thread.externalConversationId === null &&
    (thread.botId === run.botId || thread.memberBotId === run.botId);
  if (!isPrivate) return;
  const chatBusy = async () =>
    (await deps.prisma.run.findFirst({
      where: { threadId: run.threadId, ...liveInChatPeerWhere(run, new Date()) },
      select: { id: true },
    })) !== null;
  if (!(await chatBusy())) return;
  await wakeRun(deps.jobs, run.id, { at: new Date(now.getTime() + PRIVATE_CHAT_WAIT_MS) });
  // A run that ended before the backup wake was saved found nothing to wake.
  if (!(await chatBusy())) await wakeRun(deps.jobs, run.id);
}

/**
 * Finds runs held for a private bot chat: queued runs waiting on the active turn (resumed
 * waiting_input runs, follow_ups, user turns, helper_results) and crash-recovered expired-lease
 * runs waiting for the live peer to finish, while excluding quota waits and setup-failure backoffs.
 * Work queued for the bot is excluded too: the caller starts it one run at a time.
 */
export async function findHeldPrivateChatRunIds(
  prisma: PrismaClient,
  run: { id: string; botId: string; threadId: string },
  waitsItsTurn: (run: Pick<Run, "trigger" | "clientNonce" | "startedAt">) => boolean,
): Promise<string[]> {
  const now = new Date();
  const candidates = await prisma.run.findMany({
    where: {
      id: { not: run.id },
      threadId: run.threadId,
      botId: run.botId,
      trigger: { not: BACKGROUND_HELPER_TRIGGER },
      ...HOLDS_CHAT,
      thread: privateBotThreadFor(run.botId),
      OR: [
        {
          status: "queued",
          wakeAt: { gt: now },
          error: null,
          retryOfRunId: null,
          OR: [{ checkpoint: null }, { checkpoint: { not: "quota" } }],
        },
        {
          status: { in: ["leased", "running"] },
          leaseExpiresAt: { lte: now },
        },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      status: true,
      trigger: true,
      clientNonce: true,
      startedAt: true,
      attempts: { orderBy: { fence: "desc" }, take: 1, select: { status: true } },
    },
  });
  return candidates
    .filter(
      (candidate) =>
        candidate.id !== run.id &&
        !waitsItsTurn(candidate) &&
        (candidate.status !== "queued" || candidate.attempts?.[0]?.status !== "setup_failed"),
    )
    .map((candidate) => candidate.id);
}
