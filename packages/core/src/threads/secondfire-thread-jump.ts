import type { MessageIdentity, ThreadHistory } from "../messages/message-pages.js";
import { leaveThreadWindow, newestMessageSeq } from "../messages/message-pages.js";
import { keepPlacedLines } from "./secondfire-call-order.js";

/**
 * The chat to open an old page beside: what is on screen when live events took it further than
 * `read`, which was requested together with the page. Either way it has the lines a call wrote
 * while the page was on its way.
 */
export function threadBesidePage<
  TMessage extends MessageIdentity,
  TSnapshot extends ThreadHistory<TMessage> & { cursor?: number },
>(onScreen: TSnapshot | null, read: TSnapshot, newerCursor: number | null): TSnapshot {
  if (onScreen?.threadId !== read.threadId) return read;
  if ((onScreen.cursor ?? -1) > (read.cursor ?? -1))
    return leaveThreadWindow<TMessage, TSnapshot>(onScreen, newerCursor);
  return keepPlacedLines<TMessage, TSnapshot>(onScreen, read);
}

/**
 * Whether a page has to be read again, together with `read`. While both were on their way the
 * chat on screen went further than `read`, and so many messages came that it is a later part of
 * the chat which does not touch what it was `before`. It has not kept the lines the page can lack.
 */
export function readTooEarly<
  TSnapshot extends ThreadHistory<MessageIdentity> & { cursor?: number },
>(before: TSnapshot | null, now: TSnapshot | null, read: TSnapshot): boolean {
  if (now?.threadId !== read.threadId || now.olderCursor === null) return false;
  if ((now.cursor ?? -1) <= (read.cursor ?? -1)) return false;
  const newest = before?.threadId === now.threadId ? newestMessageSeq(before.messages) : null;
  return newest === null || newest < now.olderCursor - 1;
}

/**
 * What to read a chat again with, so that the server lists the lines a call wrote late in events
 * that never came here. A page read at the same time for a chat not yet on screen needs
 * `since: null` for them.
 */
export function readSince(
  onScreen: { botId?: string; cursor?: number } | null | undefined,
  { botId }: { botId?: string; groupId?: string },
): { since?: number } {
  return botId && onScreen?.botId === botId ? { since: onScreen.cursor } : {};
}
