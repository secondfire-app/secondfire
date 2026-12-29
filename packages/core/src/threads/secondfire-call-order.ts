/**
 * A call can write words after the bot's answer to them, at the place where they were said. The
 * event names the messages they come before, so a chat already on screen puts them there too.
 */
export function placeCallMessage<T extends { id: string }>(
  messages: T[],
  id: string,
  placeBefore: unknown,
): T[] {
  if (!Array.isArray(placeBefore)) return messages;
  const from = messages.findIndex((message) => message.id === id);
  const to = messages.findIndex((message) => placeBefore.includes(message.id));
  if (from < 0 || to < 0 || to > from) return messages;
  const moved = messages[from]!;
  return [
    ...messages.slice(0, to),
    moved,
    ...messages.slice(to, from),
    ...messages.slice(from + 1),
  ];
}
