import type { QueryClient } from "@tanstack/react-query";

export const personCallIndexKey = (userId: string | undefined, spaceId: string) =>
  ["koala-person-call-unread", userId, spaceId] as const;

/** Only mounted web consumers refresh; clients without calls queries do no additional work. */
function refreshPersonCallIndexes(client: QueryClient, userId: string | undefined) {
  if (!userId) return Promise.resolve();
  return client.invalidateQueries(
    { queryKey: ["koala-person-call-unread", userId], refetchType: "active" },
    { cancelRefetch: false },
  );
}

export function refreshPersonCallsOnFrame(
  client: QueryClient,
  userId: string | undefined,
  frame: { type: string },
) {
  return frame.type === "roster" ? refreshPersonCallIndexes(client, userId) : Promise.resolve();
}

/** Every successful opening, including reconnects, repairs changes missed while disconnected. */
export async function openPersonCallStream<T>(
  open: () => Promise<T>,
  client: QueryClient,
  userId: string | undefined,
) {
  const stream = await open();
  void refreshPersonCallIndexes(client, userId);
  return stream;
}
