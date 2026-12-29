/**
 * A call can write words after the bot's answer to them, at the place where they were said. The
 * event names that place and the messages after it, so a chat already on screen puts them there
 * too. Words from before the oldest loaded page come with their own page.
 */
export function placeCallMessage<T extends { id: string; seq?: number }>(
  messages: T[],
  id: string,
  placeBefore: unknown,
  olderCursor?: number | null,
): T[] {
  if (!Array.isArray(placeBefore)) return messages;
  const from = messages.findIndex((message) => message.id === id);
  const place = messages[from]?.seq;
  if (place !== undefined && olderCursor != null && place < olderCursor)
    return messages.filter((message) => message.id !== id);
  const to = messages.findIndex(
    ({ id, seq }) =>
      placeBefore.includes(id) || (place !== undefined && seq !== undefined && seq > place),
  );
  if (from < 0 || to < 0 || to > from) return messages;
  const moved = messages[from]!;
  return [
    ...messages.slice(0, to),
    moved,
    ...messages.slice(to, from),
    ...messages.slice(from + 1),
  ];
}

/**
 * Orders merged pages by seq. A live row can lack one: it stays before the rows that followed it
 * on screen, so one placed message with a seq does not jump above the replies before it. Rows
 * with nothing numbered after them, and replies still streaming, stay last.
 */
export function orderBySeq<T extends { id: string; seq?: number }>(
  onScreen: readonly T[],
  merged: readonly T[],
): T[] {
  const keys = new Map<string, number>();
  let following = Number.POSITIVE_INFINITY;
  for (let index = onScreen.length - 1; index >= 0; index -= 1) {
    const { id, seq } = onScreen[index]!;
    if (typeof seq === "number") following = seq;
    else if (!id.startsWith("progress:")) keys.set(id, following - 0.5);
  }
  const key = (message: T) => message.seq ?? keys.get(message.id) ?? Number.POSITIVE_INFINITY;
  return [...merged].sort((a, b) => (key(a) === key(b) ? 0 : key(a) - key(b)));
}

/**
 * The chat from where its newest page starts, once an old one that was open beside it is left.
 * `readTo`: how far that one had been read on, maybe into the newest. Words a call placed between
 * the two come back with the page around them.
 */
export function fromLatestPage<
  T extends {
    messages: readonly { seq?: number }[];
    olderCursor: number | null;
    latestFrom?: number | null;
  },
>(chat: T, readTo: number): T {
  const { latestFrom, ...rest } = chat;
  if (latestFrom == null) return chat;
  const from = Math.max(latestFrom, readTo + 1);
  const messages = chat.messages.filter(({ seq }) => seq === undefined || seq >= from);
  return { ...(rest as T), messages, olderCursor: from };
}
