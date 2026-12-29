import type { MessageIdentity, ThreadHistory } from "../messages/message-pages.js";
import { leaveThreadWindow } from "../messages/message-pages.js";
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
