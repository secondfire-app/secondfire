import { createContext } from "react";

/**
 * Which chat a web image tap counts for. Empty outside chats with data levels, where a tap
 * counts for the whole session. A guarded chat (Reserved, or level not known yet) counts only its
 * own taps and the images it already showed; an open chat also honours session taps.
 */
export const RemoteImageScopeContext = createContext("");

const OPEN = "open:";

export function chatImageScope(outer: string, chatId: string, open: boolean) {
  const chat = `${outer.startsWith(OPEN) ? outer.slice(OPEN.length) : outer}/${chatId}`;
  return open ? OPEN + chat : chat;
}

function chatKey(href: string, scope: string) {
  return `${scope.startsWith(OPEN) ? scope.slice(OPEN.length) : scope}\n${href}`;
}

/** The consent keys that let an image load without a tap in this scope. */
export function remoteImageConsentKeys(href: string, scope: string): string[] {
  if (!scope) return [href];
  return scope.startsWith(OPEN) ? [href, chatKey(href, scope)] : [chatKey(href, scope)];
}

/** What a tap records: the session outside guarded chats, and the chat inside one. */
export function remoteImageTapKeys(href: string, scope: string): string[] {
  return scope ? [...(scope.startsWith(OPEN) ? [href] : []), chatKey(href, scope)] : [href];
}

/**
 * An image an open chat shows: it keeps showing while the chat's level is checked again, since
 * its host already has the request. Nothing is recorded outside chats with levels.
 */
export function remoteImageShownKeys(href: string, scope: string): string[] {
  return scope.startsWith(OPEN) ? [chatKey(href, scope)] : [];
}
