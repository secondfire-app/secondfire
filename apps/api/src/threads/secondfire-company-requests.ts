import { createHash } from "node:crypto";
import type {
  Actor,
  CompanyRequestCursor,
  CompanyRequestLink,
  CompanyRequestsPage,
  DashboardCardItem,
} from "@secondfire/contracts";
import {
  askHasReversingMarks,
  ClientError,
  cutWholeMarks,
  plainTextFromMarkdown,
  showReversingMarks,
  sliceWellFormed,
} from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { isSpaceMember, restrictedMemoryThreadIds, runAsTenant } from "@secondfire/db";
import { pilotEnabled, pilotWorkspaceAppEnabled } from "@secondfire/secondfire/runtime";
import {
  currentWebAliasAccess,
  webAliasConfinesToDesignatedSpace,
} from "@secondfire/secondfire/web-alias-access";
import type { RouterContext } from "../routes/context.js";
import { listDashboardCards } from "./dashboard.js";

class DashboardUnavailableError extends ClientError {
  constructor() {
    super("NOT_FOUND", "Not Found");
  }
}

export function companyRequests({ deps, authed }: RouterContext) {
  return authed.dashboard.companyRequests.handler(({ context, input }) => {
    if (!pilotEnabled() || !pilotWorkspaceAppEnabled("dashboard"))
      throw new DashboardUnavailableError();
    return readCompanyRequests(deps.prisma, context.actor, input.cursor);
  });
}

// Bound work even for a company with many empty Spaces. The dashboard separately bounds
// the number of messages it decrypts. A page may end midway through the first Space.
const SPACES_PER_PAGE = 4;
export async function companyMemberships(prisma: PrismaClient, { spaceId, userId }: Actor) {
  if (!(await isSpaceMember(prisma, { userId, spaceId }, { notPaused: true }))) return null;
  const members = await prisma.spaceMember.findMany({
    where: {
      userId,
      space: {
        organization: { spaces: { some: { id: spaceId } } },
        pausedAt: null,
        deletingAt: null,
      },
    },
    select: {
      id: true,
      organizationId: true,
      spaceId: true,
      role: true,
      space: { select: { name: true } },
    },
    orderBy: { spaceId: "asc" },
  });
  if (!members.some((member) => member.spaceId === spaceId)) return null;
  // A cursor never confers access. It only detects a changed membership between pages.
  const scope = createHash("sha256")
    .update(JSON.stringify([userId, spaceId, members]))
    .digest("hex");
  return { scope, members, others: members.filter((member) => member.spaceId !== spaceId) };
}

function cardLink(card: DashboardCardItem, hidden: boolean): CompanyRequestLink {
  const { id, botId, createdAt, kind } = card;
  const link = { kind: "card" as const, id, botId, createdAt };
  if (hidden) return link;
  // Detect marks in the original, including text that does not fit in this link.
  const plain = plainTextFromMarkdown(card.title);
  const title = showReversingMarks(plain);
  return {
    ...link,
    title: cutWholeMarks(title, sliceWellFormed(title, 160).length),
    ...(title !== plain || askHasReversingMarks(card.block) ? { marked: true as const } : {}),
    ...(kind === "app_connect" || kind === "mcp_approval" ? { connect: true as const } : {}),
  };
}

/** Resolve every Space from current membership, then use its own tenant and answer rights.
 * No cursor or Space identifier from the caller is used to establish a tenant. */
export async function readCompanyRequests(
  prisma: PrismaClient,
  actor: Actor,
  cursor?: CompanyRequestCursor,
): Promise<CompanyRequestsPage | null> {
  if (webAliasConfinesToDesignatedSpace(currentWebAliasAccess())) return { sources: [] };
  const membership = await companyMemberships(prisma, actor);
  if (!membership || (cursor && membership.scope !== cursor.scope)) return null;
  const { others, scope } = membership;
  const start = cursor ? others.findIndex((member) => member.spaceId === cursor.spaceId) : 0;
  if (start < 0) return null;
  const page: CompanyRequestsPage = { sources: [] };
  for (const { spaceId, space } of others.slice(start, start + SPACES_PER_PAGE)) {
    const source = { ...actor, spaceId };
    const home = cursor?.spaceId === spaceId ? { before: cursor.before } : {};
    const result = await runAsTenant(source, async () => {
      const list = await listDashboardCards(prisma, source, {
        status: "pending",
        home,
        limit: 100,
      });
      if (!list.home) return null;
      const hidden = await restrictedMemoryThreadIds(prisma, [
        ...new Set(list.items.map((row) => row.threadId)),
      ]);
      const requests: CompanyRequestLink[] = [
        ...list.home.takeovers.map((screen) => ({ kind: "screen" as const, ...screen })),
        ...list.items
          .filter((row) => row.canAnswer && row.status === "pending")
          .map((row) => cardLink(row, hidden.has(row.threadId))),
      ];
      return { requests, before: list.home.next };
    });
    if (!result) return null;
    if (result.requests.length)
      page.sources.push({ spaceId, name: space.name, requests: result.requests });
    if (result.before) {
      page.next = { scope, spaceId, before: result.before };
      break;
    }
  }
  const following = others[start + SPACES_PER_PAGE];
  if (!page.next && following) page.next = { scope, spaceId: following.spaceId };
  // Losing access during a slow read discards even results from the first source.
  if (others.length && (await companyMemberships(prisma, actor))?.scope !== scope) return null;
  return page;
}
