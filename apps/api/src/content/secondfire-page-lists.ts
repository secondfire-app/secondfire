import { GUEST_PAGE_LISTS_REFUSAL } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { IsolationError } from "@rakazo/db";
import { pilotWorkspaceInsider } from "@rakazo/koala-pilot/data-levels";
import { readPageReview } from "./page-collaboration.js";
import { pageBindings } from "./page-collection-sharing.js";

type PageListsAccess = {
  spaceId: string;
  ownerId: string;
  readerId: string;
  /** Readers outside the Space keep the page's own sharing rules. */
  readerInSpace: boolean;
};

/**
 * A page reaches lists with its owner's access, so both the owner and a reader from the Space
 * must be internal members now, whatever they were when the page was shared.
 */
export async function assertPageListsAllowed(
  prisma: PrismaClient,
  { spaceId, ownerId, readerId, readerInSpace }: PageListsAccess,
) {
  if (readerInSpace && !(await pilotWorkspaceInsider(prisma, { spaceId, userId: readerId })))
    throw new ClientError("FORBIDDEN", GUEST_PAGE_LISTS_REFUSAL);
  // Like an owner who left: the page keeps working, its lists do not.
  if (!(await pilotWorkspaceInsider(prisma, { spaceId, userId: ownerId })))
    throw new IsolationError();
}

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
