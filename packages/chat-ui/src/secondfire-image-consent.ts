import { createContext } from "react";

/**
 * The guarded conversation a tap to load a web image counts for. Empty outside guarded chats,
 * where a tap counts for the whole session. Only a tap records consent, never a render.
 */
export const RemoteImageScopeContext = createContext("");

export function remoteImageConsentKey(href: string, scope: string) {
  return scope ? `${scope}\n${href}` : href;
}
