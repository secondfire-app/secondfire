import { GUEST_PAGE_LISTS_REFUSAL } from "@secondfire/contracts";
import { ClientError, isSecondfirePilot } from "@secondfire/core";
import type { Prisma, PrismaClient } from "@secondfire/db";
import { GUEST_ROLE, IsolationError } from "@secondfire/db";
import { pilotWorkspaceInsider } from "@secondfire/secondfire/data-levels";

/** With Pilot on, a page shared with the whole Space reaches its internal members, never guests. */
export const internalSpaceMember = (): Prisma.SpaceMemberWhereInput =>
  isSecondfirePilot() ? { member: { role: { not: GUEST_ROLE } } } : {};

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
