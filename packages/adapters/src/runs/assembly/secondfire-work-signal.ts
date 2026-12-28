import type { SpaceChangeKind } from "@secondfire/contracts";
import { isSecondfirePilot } from "@secondfire/core";
import { Prisma, reservedThreadSql } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";

type ReservedLookup = {
  $queryRaw: <T = unknown>(query: Prisma.Sql) => Promise<T>;
};

/** Reserved chats do not keep work moving. Pilot off skips the lookup. A lookup error stays closed. */
export async function workThreadIsReserved(
  prisma: ReservedLookup,
  threadId: string,
): Promise<boolean> {
  if (!isSecondfirePilot()) return false;
  try {
    const rows = await prisma.$queryRaw<{ reserved: boolean }[]>(
      Prisma.sql`SELECT ${reservedThreadSql(Prisma.sql`${threadId}`)} AS reserved`,
    );
    return rows[0]?.reserved === true;
  } catch (error) {
    getLogger().warn("work_continuity.reserved_lookup_failed", { error });
    return true;
  }
}

/** Content-free signal after a scratchpad write has committed. */
export function signalScratchpadChange(
  events: {
    publishSpaceChange?: (spaceId: string, kind: SpaceChangeKind) => Promise<unknown> | unknown;
  },
  spaceId: string,
): void {
  void events.publishSpaceChange?.(spaceId, "scratchpad");
}
