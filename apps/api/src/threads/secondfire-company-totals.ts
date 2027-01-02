import type { Actor, CompanyTotalsPage, CompanyTotalsQuery } from "@secondfire/contracts";
import { activitySections, isRunWorking, isSecondfirePilot, wallClock } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { isOwnerRole, runAsTenant, visibleBotWhere } from "@secondfire/db";
import {
  currentWebAliasAccess,
  webAliasConfinesToDesignatedSpace,
} from "@secondfire/secondfire/web-alias-access";
import type { RouterContext } from "../routes/context.js";
import { listSpaceRuns } from "./runs.js";
import { companyMemberships } from "./secondfire-company-requests.js";
import { countHomeResults } from "./secondfire-home-results.js";

export function companyTotalsRoute({ authed, deps }: RouterContext) {
  return authed.runs.companyTotals.handler(({ context, input }) =>
    readCompanyTotals(deps.prisma, context.actor, input),
  );
}

// As on Home, one chat counts once. An unanswered question wins over another run in the chat.
async function workingChats(db: PrismaClient, actor: Actor, now: Date) {
  const active = await listSpaceRuns(db, actor, "active");
  if (!active.length) return 0;
  const sleeping = await db.threadRead.findMany({
    where: { userId: actor.userId, spaceId: actor.spaceId, snoozedUntil: { gt: now } },
    select: {
      snoozedUntil: true,
      thread: { select: { groupId: true, botId: true, memberBotId: true } },
    },
  });
  const chats = (groups: boolean) =>
    sleeping.flatMap(({ thread, snoozedUntil }) => {
      const id = groups ? thread.groupId : (thread.memberBotId ?? thread.botId);
      return id ? [{ id, unread: false, snoozedUntil: snoozedUntil?.toISOString() }] : [];
    });
  const { working, attention } = activitySections({
    active,
    recent: [],
    bots: chats(false),
    groups: chats(true),
    now: now.getTime(),
  });
  return [...working, ...attention].filter((run) => isRunWorking(run.status)).length;
}

const perPage = 4;

/** The selected company is anchored to the open Space. The client never supplies a list
 * of authorized tenants. The only cross-Space member field returned is a distinct count. */
export async function readCompanyTotals(
  db: PrismaClient,
  actor: Actor,
  { timezone, cursor }: CompanyTotalsQuery,
  now = new Date(),
): Promise<CompanyTotalsPage | null> {
  if (!isSecondfirePilot() || webAliasConfinesToDesignatedSpace(currentWebAliasAccess()))
    return null;
  const company = await companyMemberships(db, actor);
  if (!company || (cursor && company.scope !== cursor.scope)) return null;
  const { members, scope } = company;
  const start = cursor ? members.findIndex(({ spaceId }) => cursor.spaceId === spaceId) : 0;
  if (start < 0) return null;
  const page: CompanyTotalsPage = { day: wallClock(now, timezone).slice(0, 10), spaces: [] };
  if (!cursor) {
    const [row] = await db.$queryRaw<{ count: number }[]>`
      SELECT count(DISTINCT "userId")::int AS count FROM space_members
      WHERE "spaceId" = ANY(${members.map(({ spaceId }) => spaceId)}::text[])`;
    page.people = row!.count;
  }
  for (const { spaceId, space, role } of members.slice(start, start + perPage)) {
    const source = { ...actor, spaceId };
    const owner = isOwnerRole(role);
    const totals = await runAsTenant(source, async () => ({
      spaceId,
      name: space.name,
      people: await db.spaceMember.count({ where: { spaceId } }),
      bots: await db.bot.count({
        where: { spaceId, archivedAt: null, AND: [visibleBotWhere(source.userId, owner)] },
      }),
      working: await workingChats(db, source, now),
      ...(await countHomeResults(db, source, owner, now, timezone)),
    }));
    page.spaces.push(totals);
  }
  const next = members[start + perPage];
  if (next) page.next = { scope, spaceId: next.spaceId };
  return (await companyMemberships(db, actor))?.scope === scope ? page : null;
}
