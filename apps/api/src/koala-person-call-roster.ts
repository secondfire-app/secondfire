import type { PersonCallRoster } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { personCallChatIndex } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";

/** Attach only changed indexes to the existing, throttled roster stream. Ordinary frames stay identical. */
export function personCallRosterFrames(prisma: PrismaClient, userId: string) {
  let previous = new Map<string, PersonCallRoster[number]["chats"]>();
  return async () => {
    const current = new Map<string, PersonCallRoster[number]["chats"]>();
    // Some stream-only adapters do not expose a database.
    let rows: Awaited<ReturnType<typeof personCallChatIndex>>;
    try {
      rows = prisma ? await personCallChatIndex(prisma, userId) : [];
    } catch (error) {
      // A decoration lookup must not interrupt the existing alert and roster stream.
      getLogger().error("person call roster index", error);
      return { type: "roster" as const };
    }
    for (const { spaceId, ...chat } of rows) {
      const chats = current.get(spaceId) ?? [];
      chats.push(chat);
      current.set(spaceId, chats);
    }
    const changes: PersonCallRoster = [];
    for (const spaceId of new Set([...current.keys(), ...previous.keys()])) {
      const chats = current.get(spaceId) ?? [];
      if (JSON.stringify(chats) !== JSON.stringify(previous.get(spaceId) ?? []))
        changes.push({ spaceId, chats });
    }
    previous = current;
    return { type: "roster" as const, ...(changes.length ? { personCalls: changes } : {}) };
  };
}
