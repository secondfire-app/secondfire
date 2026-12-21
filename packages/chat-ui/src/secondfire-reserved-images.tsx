import type { ReactNode } from "react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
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

type LevelChat = {
  threadId: string;
  voiceLocalOnly?: boolean;
  messages: readonly { id: string }[];
};

/**
 * The open chat's level as the server reads it now. A cached or reused snapshot can carry a level
 * from before a reclassification, so the level is unknown until a fresh read confirms it, and
 * again after every `recheck` (a level change the server signalled). A new message in the chat or
 * in the chat it was opened from reads it again without hiding anything meanwhile.
 */
export function useConfirmedChatLevel(
  chat: LevelChat | null | undefined,
  read: (
    signal: AbortSignal,
  ) => Promise<{ voiceLocalOnly?: boolean; threadId?: string } | undefined>,
  parent?: LevelChat | null,
): { level: Classified; recheck: () => void } {
  const readRef = useRef(read);
  readRef.current = read;
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState<{ key: string; level: Classified }>();
  // Without levels the server sends none, and a chat is open.
  const threadId = chat?.voiceLocalOnly === undefined ? undefined : chat.threadId;
  const key = threadId === undefined ? undefined : `${threadId}#${round}`;
  const latest = `${chat?.messages.at(-1)?.id}/${parent?.messages.at(-1)?.id}`;
  useEffect(() => {
    if (key === undefined) return;
    const controller = new AbortController();
    readRef.current(controller.signal).then(
      // A level read for another chat says nothing about this one.
      (level) => {
        const mine = level?.threadId === undefined || level.threadId === threadId;
        if (!controller.signal.aborted) setSeen({ key, level: mine ? level : undefined });
      },
      // A level that could not be read stays unknown, which keeps the chat guarded.
      () => {
        if (!controller.signal.aborted) setSeen({ key, level: undefined });
      },
    );
    return () => controller.abort();
  }, [key, threadId, latest]);
  const recheck = useCallback(() => setRound((n) => n + 1), []);
  if (key === undefined) return { level: {}, recheck };
  return { level: seen?.key === key ? seen.level : undefined, recheck };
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
