import type { Actor, CompanyTotalsPage, CompanyTotalsQuery } from "@secondfire/contracts";
import { COMPANY_PREVIEW_ROWS } from "@secondfire/contracts";
import { activitySections, isRunWorking, isSecondfirePilot, wallClock } from "@secondfire/core";
import { jobRequest } from "@secondfire/core/secondfire-home";
import type { PrismaClient } from "@secondfire/db";
import { isOwnerRole, runAsTenant, visibleBotWhere } from "@secondfire/db";
import {
  currentWebAliasAccess,
  webAliasConfinesToDesignatedSpace,
} from "@secondfire/secondfire/web-alias-access";
import type { RouterContext } from "../routes/context.js";
import { listSpaceRuns } from "./runs.js";
import { companyMemberships } from "./secondfire-company-requests.js";
import { countHomeResults, readHomeResults } from "./secondfire-home-results.js";

export function companyTotalsRoute({ authed, deps }: RouterContext) {
  return authed.runs.companyTotals.handler(({ context, input }) =>
    readCompanyTotals(deps.prisma, context.actor, input),
  );
}

// As on Home, one chat counts once. An unanswered question wins over another run in the chat.
async function workingChats(db: PrismaClient, actor: Actor, now: Date, preview?: true) {
  const active = await listSpaceRuns(db, actor, "active", undefined, undefined, preview);
  if (!active.length) return [];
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
  return [...working, ...attention].filter((run) => isRunWorking(run.status));
}

const perPage = 4;

/** The selected company is anchored to the open Space. The client never supplies a list
 * of authorized tenants. The only cross-Space member field returned is a distinct count. */
export async function readCompanyTotals(
  db: PrismaClient,
  actor: Actor,
  { timezone, cursor, preview }: CompanyTotalsQuery,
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
    const totals = await runAsTenant(source, async () => {
      const active = await workingChats(db, source, now, preview);
      // A menu needs only counts. The overview reuses the ordinary authorized first page,
      // including its counts, instead of reading or decrypting a second set of results.
      const results = preview
        ? await readHomeResults(db, source, { timezone }, now, COMPANY_PREVIEW_ROWS)
        : undefined;
      if (preview && !results?.totals) return null;
      return {
        spaceId,
        name: space.name,
        people: await db.spaceMember.count({ where: { spaceId } }),
        bots: await db.bot.count({
          where: { spaceId, archivedAt: null, AND: [visibleBotWhere(source.userId, owner)] },
        }),
        working: active.length,
        ...(results?.totals ?? (await countHomeResults(db, source, owner, now, timezone))),
        ...(results && {
          preview: {
            working: active.slice(0, COMPANY_PREVIEW_ROWS).map((run) => {
              const request = jobRequest(run);
              return {
                botId: run.botId,
                threadId: run.threadId,
                groupId: run.groupId,
                startedAt: run.home?.startedAt,
                computer: !!run.home?.computer,
                label: request.kind === "words" ? request.text : "",
              };
            }),
            finished: results.items,
          },
        }),
      };
    });
    if (!totals) return null;
    page.spaces.push(totals);
  }
  const next = members[start + perPage];
  if (next) page.next = { scope, spaceId: next.spaceId };
  return (await companyMemberships(db, actor))?.scope === scope ? page : null;
}
