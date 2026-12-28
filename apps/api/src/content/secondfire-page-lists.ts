import type { PrismaClient } from "@secondfire/db";
import { readPageReview } from "./page-collaboration.js";
import { pageBindings } from "./page-collection-sharing.js";
import { assertPageListsAllowed } from "./secondfire-page-guests.js";

/** The live signals of a page's lists follow the same rule as reading them. */
export async function assertFollowedPageLists(
  prisma: PrismaClient,
  viewer: { userId: string; spaceId: string },
  pageId: string,
) {
  const access = await readPageReview(prisma, viewer, pageId, async (tx, { page, owner }) => {
    const version = await tx.pageVersion.findUnique({
      where: { pageId_version: { pageId, version: page.currentVersion } },
      select: { source: true },
    });
    if (!version || Object.keys(pageBindings(version.source)).length === 0) return null;
    const inSpace =
      owner ||
      (await tx.spaceMember.count({ where: { spaceId: page.spaceId, userId: viewer.userId } })) > 0;
    return { spaceId: page.spaceId, ownerId: page.userId, readerInSpace: inSpace };
  });
  if (access) await assertPageListsAllowed(prisma, { ...access, readerId: viewer.userId });
}
