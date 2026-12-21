import type { ReactNode } from "react";
import { useContext } from "react";
import { RemoteImagesContext } from "./markdown";
import {
  MarkdownLinkPromptProvider,
  useMarkdownLinkAppOrigin,
  useMarkdownLinkCopy,
} from "./markdown-link-prompt";
import { RemoteImageScopeContext } from "./secondfire-image-consent";

export { RemoteImageScopeContext } from "./secondfire-image-consent";

type Classified = { voiceLocalOnly?: boolean } | null | undefined;

/**
 * Whether chats read together are Reserved: true when one is, undefined while one is still
 * loading. The server always sends the level when levels are on, so a loaded chat without one
 * is open.
 */
export function chatsReserved(...chats: Classified[]): boolean | undefined {
  if (chats.some((chat) => chat?.voiceLocalOnly === true)) return true;
  if (chats.some((chat) => !chat)) return undefined;
  return false;
}

const noTrustedSites: readonly string[] = [];

/**
 * A web image request or an opened link can carry chat text to its host. So a Reserved chat, or
 * one whose level is not known yet, keeps web images waiting for a tap and asks before every
 * external link, whatever the reader's settings say. An image tap there counts for that chat only.
 */
export function ReservedChatContent({
  reserved,
  chatId,
  children,
}: {
  reserved: boolean | undefined;
  chatId: string;
  children: ReactNode;
}) {
  const outerScope = useContext(RemoteImageScopeContext);
  const copy = useMarkdownLinkCopy();
  const appOrigin = useMarkdownLinkAppOrigin();
  if (reserved === false) return children;
  return (
    <RemoteImagesContext.Provider value={false}>
      <RemoteImageScopeContext.Provider value={`${outerScope}/${chatId}`}>
        <MarkdownLinkPromptProvider copy={copy} appOrigin={appOrigin} trustedSites={noTrustedSites}>
          {children}
        </MarkdownLinkPromptProvider>
      </RemoteImageScopeContext.Provider>
    </RemoteImagesContext.Provider>
  );
}
