import type { Actor, DashboardListInput, DashboardListOutput } from "@secondfire/contracts";
import { isSecondfirePilot } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { Prisma } from "@secondfire/db";

type Page = NonNullable<DashboardListInput>["home"];
type Requests = NonNullable<DashboardListOutput["home"]>;
type Thread = { id: string; groupId: string | null };
export type PendingRow = { id: string; createdAt: Date; seq: number; threadId: string };

// Bound the number of messages decrypted per request. A full page of other people's cards
// must still lead to the next page, even when no card on this one is actionable.
const HOME_PAGE_SIZE = 100;

export function homeScan(page: Page, limit: number) {
  const pos = page?.before;
  return {
    columns: page ? Prisma.sql`, m."createdAt", m.seq, m."threadId"` : Prisma.empty,
    before: pos
      ? Prisma.sql`AND (m."createdAt", m.seq, m."threadId") <
        (${new Date(pos.createdAt)}::timestamp, ${pos.seq}, ${pos.threadId})`
      : Prisma.empty,
    tieBreak: page ? Prisma.sql`, m."threadId" DESC` : Prisma.empty,
    limit: page ? HOME_PAGE_SIZE + 1 : limit,
  };
}

/** Narrow the dashboard's visible threads to the viewer's own waits in one query. */
export async function homeRequests(
  prisma: PrismaClient,
  actor: Actor,
  visibleBot: Prisma.BotWhereInput,
  threads: Thread[],
  rows: PendingRow[],
  page: Page,
): Promise<{ pendingRows: { id: string }[]; requests: { home?: Requests } }> {
  if (!page) return { pendingRows: rows, requests: {} };
  const home: Requests = { takeovers: [] };
  if (rows.length > HOME_PAGE_SIZE) {
    const last = rows[HOME_PAGE_SIZE - 1]!;
    home.next = { createdAt: last.createdAt.toISOString(), seq: last.seq, threadId: last.threadId };
  }
  if (!page.before && threads.length) {
    const groups = new Map(threads.map(({ id, groupId }) => [id, groupId]));
    const waiting = await prisma.run.findMany({
      where: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        status: "waiting_takeover",
        threadId: { in: [...groups.keys()] },
        bot: { archivedAt: null, AND: [visibleBot] },
      },
      select: { threadId: true, botId: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    home.takeovers = waiting.map((run) => ({ ...run, groupId: groups.get(run.threadId) ?? null }));
  }
  return { pendingRows: rows.slice(0, HOME_PAGE_SIZE), requests: { home } };
}

/** A short card needs the same reminder limit as an open email, for every approval tool. */
export async function addHomeDeadlines(
  prisma: PrismaClient,
  actor: Actor,
  items: DashboardListOutput["items"],
) {
  if (!isSecondfirePilot()) return;
  const approvals = items.flatMap((card) =>
    card.canAnswer && card.runId && card.block.kind === "ask" && card.block.approvalEffectId
      ? [{ id: card.block.approvalEffectId, card }]
      : [],
  );
  if (!approvals.length) return;
  const effects = await prisma.externalEffect.findMany({
    where: {
      spaceId: actor.spaceId,
      id: { in: approvals.map(({ id }) => id) },
      status: "intended",
      approvalDeadline: { not: null },
      run: { spaceId: actor.spaceId, userId: actor.userId, status: "waiting_input" },
    },
    select: { id: true, runId: true, approvalDeadline: true },
  });
  const byId = new Map(effects.map((effect) => [effect.id, effect]));
  for (const { id, card } of approvals) {
    const effect = byId.get(id);
    if (effect?.runId === card.runId && effect.approvalDeadline)
      card.approvalDeadline = effect.approvalDeadline.toISOString();
  }
}
