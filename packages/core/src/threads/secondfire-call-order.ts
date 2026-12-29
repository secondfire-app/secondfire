interface Row {
  id: string;
  seq?: number;
  callId?: string;
  blocks?: readonly { kind: string }[];
}

interface Chat<T extends Row> {
  olderCursor: number | null;
  /** Lines a call wrote late. A page read before one of them lacks it. */
  placed?: readonly T[];
}

/**
 * A call can write words after the bot's answer to them, at the place where they were said. The
 * event names that place and the messages after it, so a chat already on screen puts them there
 * too. Words from before the oldest loaded page are kept until their page is loaded.
 */
export function placeCallMessage<T extends Row>(
  chat: Chat<T>,
  messages: T[],
  id: string,
  placeBefore: unknown,
): { messages: T[]; placed?: readonly T[] } {
  const from = messages.findIndex((message) => message.id === id);
  const line = messages[from];
  if (!Array.isArray(placeBefore) || !line) return { messages };
  const rest = messages.filter((message) => message !== line);
  const place = line.seq;
  const placed =
    place === undefined
      ? {}
      : { placed: [...(chat.placed ?? []).filter((other) => other.id !== id), line] };
  if (place !== undefined && chat.olderCursor !== null && place < chat.olderCursor)
    return { messages: rest, ...placed };
  const to = messages.findIndex(
    ({ id, seq }) =>
      placeBefore.includes(id) || (place !== undefined && seq !== undefined && seq > place),
  );
  if (to < 0 || to > from) return { messages, ...placed };
  return { messages: [...rest.slice(0, to), line, ...rest.slice(to)], ...placed };
}

/** The chat's rows with the lines that were placed from `from` on, before what it has loaded. */
export function withPlacedLines<T extends Row>(
  chat: Chat<T> & { messages: readonly T[] },
  from: number | null,
  upTo = Number.POSITIVE_INFINITY,
): readonly T[] {
  const known = new Set(chat.messages.map(({ id }) => id));
  const lines = (chat.placed ?? []).filter(
    ({ id, seq = 0 }) =>
      seq >= (from ?? 0) && seq <= upTo && seq < (chat.olderCursor ?? 0) && !known.has(id),
  );
  return lines.length ? [...lines, ...chat.messages] : chat.messages;
}

/**
 * From where the chat still has every message once it is read again. The read can stand for events
 * that never came here, and a call may have written a late line in one of them: at a number that
 * is missing from what was loaded before `recent`. Older messages stay on screen, and are read
 * again from there when the person scrolls back. A chat without a call loads nothing twice: there
 * a missing number is a message the page leaves out.
 */
export function olderCursorAfter<T extends Row>(
  chat: Chat<T> & { messages: readonly T[]; cursor?: number },
  recent: Chat<T> & { messages: readonly T[]; cursor?: number },
): number | null {
  const start = recent.olderCursor;
  if (start === null || (recent.cursor ?? -1) <= (chat.cursor ?? -1)) return chat.olderCursor;
  if (![...chat.messages, ...recent.messages].some(isFromCall)) return chat.olderCursor;
  let next = start;
  for (const { seq = next - 1 } of rowsBefore(chat.messages, recent.messages, start).reverse()) {
    if (seq !== next - 1) return next;
    next = seq;
  }
  return chat.olderCursor;
}

const isFromCall = ({ callId, blocks }: Row) =>
  callId !== undefined || blocks?.some(({ kind }) => kind === "voice_call") === true;

/** Where the chat starts with this page in it, which can lie inside what it has loaded. */
export function olderCursorWith(chat: Chat<Row>, page: Chat<Row>): number | null {
  const starts = ({ olderCursor }: Chat<Row>) => olderCursor ?? Number.NEGATIVE_INFINITY;
  return starts(chat) < starts(page) ? chat.olderCursor : page.olderCursor;
}

/** Whether a page that ends at `newest` ends within what is loaded, which has no gap itself. */
export function pageInside(
  chat: Chat<Row> & { messages: readonly Row[] },
  newest: number | null,
): boolean {
  return newest !== null && chat.messages.length > 0 && newest >= (chat.olderCursor ?? newest);
}

/** `recent` has every message from where it starts, so only the lines before that are kept. */
export function keepPlacedLines<T extends Row, S extends Chat<T>>(
  { placed }: Chat<T>,
  recent: S,
): S {
  const { olderCursor } = recent;
  const before = placed?.filter(({ seq = 0 }) => olderCursor !== null && seq < olderCursor);
  return before?.length ? { ...recent, placed: before } : recent;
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
  // The page can number rows that came live.
  const seqs = new Map(merged.map(({ id, seq }) => [id, seq]));
  let following = Number.POSITIVE_INFINITY;
  for (let index = onScreen.length - 1; index >= 0; index -= 1) {
    const { id } = onScreen[index]!;
    const seq = onScreen[index]!.seq ?? seqs.get(id);
    if (typeof seq === "number") following = seq;
    else if (!id.startsWith("progress:")) keys.set(id, following - 0.5);
  }
  const key = (message: T) => message.seq ?? keys.get(message.id) ?? Number.POSITIVE_INFINITY;
  return [...merged].sort((a, b) => (key(a) === key(b) ? 0 : key(a) - key(b)));
}

/**
 * What was loaded before `recent`, which has every message from `start` on. A live row has no seq
 * unless a call placed it; one that `recent` lacks came before the first row that it has.
 */
export function rowsBefore<T extends Row>(
  loaded: readonly T[],
  recent: readonly Row[],
  start: number,
): T[] {
  const ids = new Set(recent.map(({ id }) => id));
  const shared = loaded.findIndex(({ id }) => ids.has(id));
  return loaded.filter(({ seq }, index) =>
    seq === undefined ? shared < 0 || index < shared : seq < start,
  );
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
