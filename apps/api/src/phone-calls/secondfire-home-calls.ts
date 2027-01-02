import {
  blockAccess,
  homeCallStatuses,
  notifyHomeCalls,
  phoneCallBlock,
  phoneCallCardNonce,
} from "@secondfire/adapters";
import type { Actor, HomeCall, HomeCallCursor, HomeCallPage } from "@secondfire/contracts";
import { isSecondfirePilot } from "@secondfire/core";
import type { Prisma, PrismaClient } from "@secondfire/db";
import {
  canReadThreadBlocks,
  dashboardVisibility,
  lockRows,
  restrictedMemoryThreadIds,
  storedMessageBlocks,
} from "@secondfire/db";
import type { RouterContext } from "../routes/context.js";

export function homeCallRoutes({ authed, deps }: Pick<RouterContext, "authed" | "deps">) {
  const enabled = (actor: Actor) => isSecondfirePilot() && deps.phoneCalls?.enabled(actor.spaceId);
  return {
    homeAvailable: authed.phoneCalls.homeAvailable.handler(async ({ context: { actor } }) =>
      Boolean(enabled(actor) && (await blockAccess(deps.prisma, actor))),
    ),
    home: authed.phoneCalls.home.handler(({ context: { actor }, input }) =>
      enabled(actor) ? readHomeCalls(deps.prisma, actor, input.before) : null,
    ),
    finishFollowUp: authed.phoneCalls.finishFollowUp.handler(
      async ({ context: { actor }, input }) => {
        if (!enabled(actor) || !(await finishFollowUp(deps.prisma, actor, input.callId)))
          return false;
        await notifyHomeCalls(deps.events, actor);
        return true;
      },
    ),
  };
}

const select = {
  id: true,
  createdAt: true,
  connectedAt: true,
  endedAt: true,
  status: true,
  endReason: true,
  facts: true,
  toNumber: true,
  wakePending: true,
  userHangupPending: true,
  threadId: true,
  thread: { select: { groupId: true } },
  runId: true,
  botId: true,
} satisfies Prisma.PhoneCallSelect;
type Call = Prisma.PhoneCallGetPayload<{ select: typeof select }>;

async function visibleCalls(db: Prisma.TransactionClient, actor: Actor) {
  if (!(await blockAccess(db, actor))) return null;
  const { where, visibleBot } = await dashboardVisibility(db, actor);
  return {
    spaceId: actor.spaceId,
    userId: actor.userId,
    thread: where,
    bot: { spaceId: actor.spaceId, archivedAt: null, AND: [visibleBot] },
  } satisfies Prisma.PhoneCallWhereInput;
}

/** A deleted, hidden or unrelated message cannot authorize a follow-up. Read the label and goal from that card. */
async function cards(
  prisma: PrismaClient,
  actor: Actor,
  calls: Call[],
  tx?: Prisma.TransactionClient,
) {
  if (!calls.length) return [];
  const statuses = await homeCallStatuses(prisma, actor.spaceId, calls, tx);
  if (!statuses.size) return [];
  const db = tx ?? prisma;
  const active = calls.filter((call) => statuses.has(call.id));
  const reserved = await restrictedMemoryThreadIds(db, [
    ...new Set(active.map((call) => call.threadId)),
  ]);
  const candidates = active.filter((call) => !reserved.has(call.threadId));
  if (!candidates.length) return [];
  const messages = await db.message.findMany({
    where: {
      role: "bot",
      threadId: { in: candidates.map((call) => call.threadId) },
      clientNonce: { in: candidates.map((call) => phoneCallCardNonce(call.id)) },
    },
    select: { id: true, threadId: true, runId: true, botId: true, blocks: true, clientNonce: true },
  });
  const found = new Map(messages.map((message) => [message.clientNonce, message]));
  const items: HomeCall[] = [];
  for (const call of candidates) {
    const status = statuses.get(call.id);
    const message = found.get(phoneCallCardNonce(call.id));
    if (
      !status ||
      !message ||
      message.threadId !== call.threadId ||
      message.runId !== call.runId ||
      message.botId !== call.botId ||
      !canReadThreadBlocks(message.blocks, actor.userId)
    )
      continue;
    const block = phoneCallBlock(storedMessageBlocks(message));
    if (
      !block ||
      block.callId !== call.id ||
      block.to !== call.toNumber ||
      typeof block.toLabel !== "string" ||
      typeof block.goal !== "string" ||
      block.status !== call.status
    )
      continue;
    items.push({
      callId: call.id,
      messageId: message.id,
      botId: call.botId,
      threadId: call.threadId,
      runId: call.runId,
      groupId: call.thread.groupId,
      label: block.toLabel,
      goal: block.goal,
      status,
      createdAt: call.createdAt.toISOString(),
      connectedAt: call.connectedAt?.toISOString(),
      endedAt: call.endedAt?.toISOString(),
    });
  }
  return items;
}

const size = 50;

/** Page by call creation time. Only an eligible card can contribute a cursor to the response. */
async function readHomeCalls(
  prisma: PrismaClient,
  actor: Actor,
  before?: HomeCallCursor,
): Promise<HomeCallPage | null> {
  const visible = await visibleCalls(prisma, actor);
  if (!visible) return null;
  const items: HomeCall[] = [];
  let cursor = before;
  for (;;) {
    const time = cursor && new Date(cursor.createdAt);
    const rows = await prisma.phoneCall.findMany({
      where: {
        ...visible,
        wakePending: false,
        userHangupPending: false,
        status: { in: ["dialing", "connected", "on_hold", "ended"] },
        ...(cursor && time
          ? { OR: [{ createdAt: { lt: time } }, { createdAt: time, id: { lt: cursor.callId } }] }
          : {}),
      },
      select,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: size,
    });
    items.push(...(await cards(prisma, actor, rows)));
    if (items.length > size) {
      const { callId, createdAt } = items[size - 1]!;
      return { calls: items.slice(0, size), before: { callId, createdAt } };
    }
    const last = rows.at(-1);
    if (!last || rows.length < size) return { calls: items };
    cursor = { callId: last.id, createdAt: last.createdAt.toISOString() };
  }
}

async function finishFollowUp(prisma: PrismaClient, actor: Actor, callId: string) {
  return prisma.$transaction(async (tx) => {
    const locked = await lockRows(tx, { phone_calls: callId }, { spaceId: actor.spaceId });
    if (!locked.length) return false;
    const visible = await visibleCalls(tx, actor);
    if (!visible) return false;
    const call = await tx.phoneCall.findFirst({
      where: { ...visible, id: callId, status: "ended", wakePending: false },
      select,
    });
    if (!call?.facts || typeof call.facts !== "object" || Array.isArray(call.facts)) return false;
    const [item] = await cards(prisma, actor, [call], tx);
    if (item?.status !== "follow_up" && item?.status !== "change") return false;
    // Keep unrecognized fields written by a different version of the call service.
    await tx.phoneCall.update({
      where: { id: callId },
      data: { facts: { ...call.facts, handledAt: new Date().toISOString() } },
    });
    return true;
  });
}
