import type { PersonCallRoster } from "@rakazo/contracts";
import type { QueryClient } from "@tanstack/react-query";

export const personCallIndexKey = (userId: string | undefined, spaceId: string) =>
  ["koala-person-call-unread", userId, spaceId] as const;

/** Stream revisions change only the affected chat's list key; ordinary activity changes nothing. */
export function applyPersonCallRosterFrame(
  client: QueryClient,
  userId: string | undefined,
  frame: { personCalls?: PersonCallRoster },
) {
  if (!userId) return;
  for (const { spaceId, chats } of frame.personCalls ?? [])
    client.setQueryData(personCallIndexKey(userId, spaceId), chats);
}
