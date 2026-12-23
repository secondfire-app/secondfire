import { GUEST_PAGE_LISTS_REFUSAL } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { IsolationError } from "@rakazo/db";
import { pilotWorkspaceInsider } from "./data-levels.js";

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
  prisma: Pick<PrismaClient, "$queryRaw">,
  { spaceId, ownerId, readerId, readerInSpace }: PageListsAccess,
) {
  if (readerInSpace && !(await pilotWorkspaceInsider(prisma, { spaceId, userId: readerId })))
    throw new ClientError("FORBIDDEN", GUEST_PAGE_LISTS_REFUSAL);
  // Like an owner who left: the page keeps working, its lists do not.
  if (!(await pilotWorkspaceInsider(prisma, { spaceId, userId: ownerId })))
    throw new IsolationError();
}
