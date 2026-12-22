import { BACKGROUND_HELPER_TRIGGER } from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
import { HOLDS_CHAT, privateBotThreadFor, privateWaitingInputBlocker } from "@rakazo/db";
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
 * Waiting-input blocker for first-turn chat-waiting runs (bot_message, inChat routine, app
 * follow-up) in a private bot chat: keeps them queued while an open question/approval waits on
 * the same user instead of launching a parallel turn.
 */
export function privateChatWaitingInputClause(run: {
  id: string;
  botId: string;
  userId?: string;
}): Prisma.RunWhereInput {
  return {
    id: { not: run.id },
    ...privateWaitingInputBlocker(run.botId, run.userId),
  };
}

/**
 * Holds a resumed or conversational run that lost claimRun because another in-chat run is
 * currently executing in the same private bot chat. Sets a backup wakeAt and double-checks so a
 * concurrent release never strands it.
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
    routine?: { inChat: boolean } | null;
  },
): Promise<void> {
  if (run.status !== "queued" || !participatesInSingleTurnChat(run) || run.checkpoint === "quota")
    return;
  const now = new Date();
  if (run.wakeAt && run.wakeAt > now) return;
  const current = await deps.prisma.run.findUnique({
    where: { id: run.id },
    select: {
      status: true,
      checkpoint: true,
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
    current?.status !== "queued" ||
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
  // A run that ended before wakeAt was saved found nothing to wake.
  if (!(await chatBusy())) await wakeRun(deps.jobs, run.id);
}

/**
 * Finds queued runs held for a private bot chat (resumed waiting_input runs, follow_ups, user
 * turns, helper_results) while excluding quota waits and setup-failure backoffs.
 */
export async function findHeldPrivateChatRunIds(
  prisma: PrismaClient,
  run: { id: string; botId: string; threadId: string },
): Promise<string[]> {
  const candidates = await prisma.run.findMany({
    where: {
      id: { not: run.id },
      threadId: run.threadId,
      botId: run.botId,
      status: "queued",
      trigger: { not: BACKGROUND_HELPER_TRIGGER },
      ...HOLDS_CHAT,
      thread: privateBotThreadFor(run.botId),
      wakeAt: { gt: new Date() },
      error: null,
      retryOfRunId: null,
      OR: [{ checkpoint: null }, { checkpoint: { not: "quota" } }],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      attempts: { orderBy: { fence: "desc" }, take: 1, select: { status: true } },
    },
  });
  return candidates
    .filter(
      (candidate) => candidate.id !== run.id && candidate.attempts?.[0]?.status !== "setup_failed",
    )
    .map((candidate) => candidate.id);
}
