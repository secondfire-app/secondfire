import { createContext } from "react";

/**
 * The Reserved chat a tap to load a web image counts for. Empty outside Reserved chats, where a
 * tap counts for the whole session.
 */
export const RemoteImageScopeContext = createContext("");

export function remoteImageConsentKey(href: string, scope: string) {
  return scope ? `${scope}\n${href}` : href;
}
